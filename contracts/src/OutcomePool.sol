// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IResolutionOracle} from "./interfaces/IResolutionOracle.sol";

/// @title OutcomePool
/// @notice A single market's YES/NO shares and the collateral that backs every one of them.
///
///         Weesh does not pay winners out of a treasury. Shares are only ever created in
///         matched YES+NO pairs, and each pair is minted against exactly one unit of
///         collateral locked here. A payout is therefore a redistribution of collateral
///         that traders themselves posted, capped by what is actually locked. There is no
///         path in this contract that creates an obligation larger than its own balance.
///
///         The `liquidity_seed` the Structuring Agent assigns is not a giveaway either. It
///         enters as LP funding and takes real market-maker inventory risk: if the seeded
///         side loses, that capital is lost like anyone else's. `/liquidity` shows this as
///         a P&L, not as a marketing number.
///
/// @dev    PRICING: constant-product over the YES and NO reserves the pool holds, the same
///         shape as Gnosis' FixedProductMarketMaker. Marginal YES price is
///         `noReserve / (yesReserve + noReserve)`, so the two prices always sum to 1 —
///         which is what makes them readable as probabilities.
///
/// @dev    FIREWALL: this contract holds an `IResolutionOracle` and calls exactly one
///         `view` function on it. It cannot write to the attestor, and the attestor holds no
///         reference back to any pool. Market-making logic therefore cannot influence what
///         gets attested, structurally rather than by convention. Section 6 of the brief
///         requires this separation from day one; see IResolutionOracle.
contract OutcomePool is ReentrancyGuard {
    using SafeERC20 for IERC20;

    // --- Immutables -----------------------------------------------------------

    IERC20 public immutable collateral;
    IResolutionOracle public immutable oracle;
    bytes32 public immutable marketId;

    /// @notice The account whose capital seeded this market (the Weesh market-making
    ///         service). Tracked so the liquidity dashboard can separate seeded depth from
    ///         organic depth honestly rather than claiming all of it.
    address public immutable seeder;

    /// @notice Trading fee in basis points, charged on collateral in/out.
    uint16 public immutable feeBps;

    // --- Share accounting -----------------------------------------------------
    // Internal balances rather than ERC20s: fewer moving parts, no transfer hooks, and the
    // full supply picture lives in one place where the backing invariant can be checked.

    mapping(address => uint256) public yesBalance;
    mapping(address => uint256) public noBalance;

    uint256 public totalYes;
    uint256 public totalNo;

    /// @notice Collateral owed to share holders — the number of YES+NO sets outstanding.
    /// @dev    The core invariant is `collateral.balanceOf(this) >= backing + feesAccrued`,
    ///         asserted after every state-changing entry point.
    uint256 public backing;

    uint256 public feesAccrued;

    // --- LP accounting --------------------------------------------------------

    mapping(address => uint256) public lpShares;
    uint256 public totalLpShares;

    /// @notice Gross collateral each address has put in as funding, for the P&L view.
    mapping(address => uint256) public fundingContributed;
    uint256 public totalFunded;

    // --- Events ---------------------------------------------------------------

    event FundingAdded(address indexed funder, uint256 collateralIn, uint256 lpMinted, uint256 yesBack, uint256 noBack);
    event FundingRemoved(address indexed funder, uint256 lpBurned, uint256 collateralOut, uint256 yesOut, uint256 noOut);
    event Bought(address indexed buyer, bool indexed isYes, uint256 collateralIn, uint256 sharesOut);
    event Sold(address indexed seller, bool indexed isYes, uint256 sharesIn, uint256 collateralOut);
    event Redeemed(address indexed holder, IResolutionOracle.Outcome outcome, uint256 payout);
    event FeesWithdrawn(address indexed to, uint256 amount);

    // --- Errors ---------------------------------------------------------------

    error ZeroAmount();
    error MarketResolved();
    error MarketNotResolved();
    error InsufficientShares();
    error SlippageExceeded();
    error NoLiquidity();
    error BackingInvariantBroken();
    error NothingToRedeem();
    error NotSeeder();
    error ReserveDrained();

    constructor(
        address collateral_,
        address oracle_,
        bytes32 marketId_,
        address seeder_,
        uint16 feeBps_
    ) {
        require(collateral_ != address(0) && oracle_ != address(0), "zero addr");
        require(feeBps_ <= 500, "fee too high");
        collateral = IERC20(collateral_);
        oracle = IResolutionOracle(oracle_);
        marketId = marketId_;
        seeder = seeder_;
        feeBps = feeBps_;
    }

    // --- Resolution state -----------------------------------------------------

    /// @notice Whether the challenge window has closed and the outcome is payable.
    /// @dev    Reads the attestor. Trading stops the moment this flips, so nobody can trade
    ///         against a known result.
    function isResolved() public view returns (bool) {
        (bool finalized,) = oracle.finalOutcome(marketId);
        return finalized;
    }

    function resolvedOutcome() public view returns (IResolutionOracle.Outcome) {
        (, IResolutionOracle.Outcome outcome) = oracle.finalOutcome(marketId);
        return outcome;
    }

    modifier whileOpen() {
        if (isResolved()) revert MarketResolved();
        _;
    }

    // --- Reserves and prices --------------------------------------------------

    function yesReserve() public view returns (uint256) {
        return yesBalance[address(this)];
    }

    function noReserve() public view returns (uint256) {
        return noBalance[address(this)];
    }

    /// @notice Marginal YES price, scaled to 1e18. YES price + NO price == 1e18.
    function yesPrice() external view returns (uint256) {
        uint256 y = yesReserve();
        uint256 n = noReserve();
        if (y + n == 0) return 0.5e18;
        return (n * 1e18) / (y + n);
    }

    /// @dev Derived as the complement rather than computed independently. Two separate
    ///      floor divisions can sum to 1e18 - 1, which would show a UI a pair of
    ///      probabilities that do not add up. Subtracting guarantees they always do.
    function noPrice() external view returns (uint256) {
        uint256 y = yesReserve();
        uint256 n = noReserve();
        if (y + n == 0) return 0.5e18;
        return 1e18 - ((n * 1e18) / (y + n));
    }

    // --- Set mint / burn ------------------------------------------------------
    // Every share in existence is created here, in a matched pair, against locked collateral.
    // Nothing else in this contract may increase `totalYes` or `totalNo`.

    function _mintSet(address to, uint256 amount) private {
        yesBalance[to] += amount;
        noBalance[to] += amount;
        totalYes += amount;
        totalNo += amount;
        backing += amount;
    }

    function _burnSet(address from, uint256 amount) private {
        if (yesBalance[from] < amount || noBalance[from] < amount) revert InsufficientShares();
        yesBalance[from] -= amount;
        noBalance[from] -= amount;
        totalYes -= amount;
        totalNo -= amount;
        backing -= amount;
    }

    /// @dev The one assertion that makes "fully collateralized" a fact rather than a claim.
    function _assertBacked() private view {
        if (collateral.balanceOf(address(this)) < backing + feesAccrued) revert BackingInvariantBroken();
    }

    // --- Direct set mint / burn (arbitrage and exit path) ---------------------

    /// @notice Lock collateral and receive matched YES and NO shares.
    function mintSet(uint256 amount) external nonReentrant whileOpen {
        if (amount == 0) revert ZeroAmount();
        collateral.safeTransferFrom(msg.sender, address(this), amount);
        _mintSet(msg.sender, amount);
        _assertBacked();
    }

    /// @notice Return matched YES and NO shares and reclaim the collateral behind them.
    /// @dev    Available before resolution, so a holder of both sides is never trapped.
    function burnSet(uint256 amount) external nonReentrant whileOpen {
        if (amount == 0) revert ZeroAmount();
        _burnSet(msg.sender, amount);
        collateral.safeTransfer(msg.sender, amount);
        _assertBacked();
    }

    // --- Liquidity ------------------------------------------------------------

    /// @notice Add collateral as market-making inventory.
    /// @dev    Mints a set with the full amount, keeps the reserves' existing ratio (so
    ///         funding never moves the price), and returns the surplus of the richer side
    ///         to the funder as directional shares. Those returned shares are precisely the
    ///         inventory risk the funder is taking on.
    function addFunding(uint256 amount)
        external
        nonReentrant
        whileOpen
        returns (uint256 lpMinted)
    {
        if (amount == 0) revert ZeroAmount();
        collateral.safeTransferFrom(msg.sender, address(this), amount);
        _mintSet(address(this), amount);

        uint256 y = yesReserve();
        uint256 n = noReserve();
        uint256 sendBackYes;
        uint256 sendBackNo;

        if (totalLpShares == 0) {
            // First funder sets the starting price at 50/50 by keeping both sides whole.
            lpMinted = amount;
        } else {
            // Reserves before this call.
            uint256 priorY = y - amount;
            uint256 priorN = n - amount;
            uint256 poolWeight = priorY > priorN ? priorY : priorN;
            if (poolWeight == 0) revert NoLiquidity();

            uint256 keepYes = (amount * priorY) / poolWeight;
            uint256 keepNo = (amount * priorN) / poolWeight;
            sendBackYes = amount - keepYes;
            sendBackNo = amount - keepNo;

            lpMinted = (amount * totalLpShares) / poolWeight;
        }

        if (sendBackYes > 0) {
            yesBalance[address(this)] -= sendBackYes;
            yesBalance[msg.sender] += sendBackYes;
        }
        if (sendBackNo > 0) {
            noBalance[address(this)] -= sendBackNo;
            noBalance[msg.sender] += sendBackNo;
        }

        lpShares[msg.sender] += lpMinted;
        totalLpShares += lpMinted;
        fundingContributed[msg.sender] += amount;
        totalFunded += amount;

        _assertBacked();
        emit FundingAdded(msg.sender, amount, lpMinted, sendBackYes, sendBackNo);
    }

    /// @notice Withdraw market-making inventory.
    /// @dev    Returns a proportional slice of both reserves, immediately converts the
    ///         matched portion back into collateral, and leaves the funder holding the
    ///         residual directional shares. That residual is the position the pool was
    ///         carrying on their behalf — returning it is what makes the P&L real rather
    ///         than smoothed over.
    ///
    ///         Withdrawing pre-resolution frees collateral to be recycled into the next
    ///         market through Exchange OS unified margin. That recycling is the concrete
    ///         capital-efficiency claim in the pitch.
    function removeFunding(uint256 lpAmount)
        external
        nonReentrant
        returns (uint256 collateralOut, uint256 yesOut, uint256 noOut)
    {
        if (lpAmount == 0) revert ZeroAmount();
        if (lpShares[msg.sender] < lpAmount) revert InsufficientShares();

        uint256 supply = totalLpShares;
        uint256 shareYes = (yesReserve() * lpAmount) / supply;
        uint256 shareNo = (noReserve() * lpAmount) / supply;
        uint256 feeShare = (feesAccrued * lpAmount) / supply;

        lpShares[msg.sender] -= lpAmount;
        totalLpShares -= lpAmount;

        yesBalance[address(this)] -= shareYes;
        noBalance[address(this)] -= shareNo;
        yesBalance[msg.sender] += shareYes;
        noBalance[msg.sender] += shareNo;

        // Convert the matched portion straight back to collateral.
        uint256 matched = shareYes < shareNo ? shareYes : shareNo;
        if (matched > 0) {
            _burnSet(msg.sender, matched);
        }

        collateralOut = matched + feeShare;
        if (feeShare > 0) {
            feesAccrued -= feeShare;
        }
        if (collateralOut > 0) {
            collateral.safeTransfer(msg.sender, collateralOut);
        }

        yesOut = shareYes - matched;
        noOut = shareNo - matched;

        _assertBacked();
        emit FundingRemoved(msg.sender, lpAmount, collateralOut, yesOut, noOut);
    }

    // --- Trading --------------------------------------------------------------

    /// @notice Quote how many shares `investment` collateral would buy.
    function calcBuy(uint256 investment, bool buyYes_) public view returns (uint256 sharesOut) {
        uint256 y = yesReserve();
        uint256 n = noReserve();
        if (y == 0 || n == 0) revert NoLiquidity();

        uint256 net = investment - (investment * feeBps) / 10_000;
        uint256 k = y * n;

        if (buyYes_) {
            uint256 newNo = n + net;
            sharesOut = (y + net) - (k / newNo);
        } else {
            uint256 newYes = y + net;
            sharesOut = (n + net) - (k / newYes);
        }
    }

    /// @notice Quote the collateral returned for selling `sharesIn` shares.
    function calcSell(uint256 sharesIn, bool sellYes_) public view returns (uint256 collateralOut) {
        uint256 y = yesReserve();
        uint256 n = noReserve();
        if (y == 0 || n == 0) revert NoLiquidity();

        // Solving (A - R)(B - R) = k for the smaller root, where the side being sold is
        // pushed into the reserve first. `A*B - k` simplifies to `sharesIn * otherReserve`.
        uint256 a;
        uint256 b;
        uint256 product;
        if (sellYes_) {
            a = y + sharesIn;
            b = n;
            product = sharesIn * n;
        } else {
            a = n + sharesIn;
            b = y;
            product = sharesIn * y;
        }

        uint256 s = a + b;
        uint256 disc = s * s - 4 * product;
        uint256 gross = (s - Math.sqrt(disc)) / 2;

        collateralOut = gross - (gross * feeBps) / 10_000;
    }

    /// @notice Buy YES or NO with collateral.
    function buy(uint256 investment, bool buyYes_, uint256 minSharesOut)
        external
        nonReentrant
        whileOpen
        returns (uint256 sharesOut)
    {
        if (investment == 0) revert ZeroAmount();
        sharesOut = calcBuy(investment, buyYes_);
        if (sharesOut < minSharesOut) revert SlippageExceeded();

        collateral.safeTransferFrom(msg.sender, address(this), investment);

        uint256 fee = (investment * feeBps) / 10_000;
        uint256 net = investment - fee;
        feesAccrued += fee;

        // Mint a matched set into the pool, then hand the buyer their side out of it.
        _mintSet(address(this), net);

        if (buyYes_) {
            if (yesBalance[address(this)] < sharesOut) revert ReserveDrained();
            yesBalance[address(this)] -= sharesOut;
            yesBalance[msg.sender] += sharesOut;
        } else {
            if (noBalance[address(this)] < sharesOut) revert ReserveDrained();
            noBalance[address(this)] -= sharesOut;
            noBalance[msg.sender] += sharesOut;
        }

        _assertBacked();
        emit Bought(msg.sender, buyYes_, investment, sharesOut);
    }

    /// @notice Sell YES or NO back to the pool for collateral.
    function sell(uint256 sharesIn, bool sellYes_, uint256 minCollateralOut)
        external
        nonReentrant
        whileOpen
        returns (uint256 collateralOut)
    {
        if (sharesIn == 0) revert ZeroAmount();

        uint256 net = calcSell(sharesIn, sellYes_);
        if (net < minCollateralOut) revert SlippageExceeded();

        uint256 gross = calcSellGross(sharesIn, sellYes_);
        uint256 fee = gross - net;

        // Move the sold shares into the reserve.
        if (sellYes_) {
            if (yesBalance[msg.sender] < sharesIn) revert InsufficientShares();
            yesBalance[msg.sender] -= sharesIn;
            yesBalance[address(this)] += sharesIn;
        } else {
            if (noBalance[msg.sender] < sharesIn) revert InsufficientShares();
            noBalance[msg.sender] -= sharesIn;
            noBalance[address(this)] += sharesIn;
        }

        // Release collateral by burning a matched set out of the reserve.
        if (yesBalance[address(this)] < gross || noBalance[address(this)] < gross) revert ReserveDrained();
        _burnSet(address(this), gross);

        feesAccrued += fee;
        collateralOut = net;
        collateral.safeTransfer(msg.sender, collateralOut);

        _assertBacked();
        emit Sold(msg.sender, sellYes_, sharesIn, collateralOut);
    }

    /// @dev Pre-fee collateral released by a sell; the fee is the difference against `calcSell`.
    function calcSellGross(uint256 sharesIn, bool sellYes_) public view returns (uint256) {
        uint256 y = yesReserve();
        uint256 n = noReserve();
        if (y == 0 || n == 0) revert NoLiquidity();

        uint256 a;
        uint256 b;
        uint256 product;
        if (sellYes_) {
            a = y + sharesIn;
            b = n;
            product = sharesIn * n;
        } else {
            a = n + sharesIn;
            b = y;
            product = sharesIn * y;
        }

        uint256 s = a + b;
        return (s - Math.sqrt(s * s - 4 * product)) / 2;
    }

    // --- Settlement -----------------------------------------------------------

    /// @notice Claim collateral for winning shares once the outcome is final.
    /// @dev    Because every share was minted against locked collateral, the total claimable
    ///         across all holders is exactly `backing`. Payout can never exceed what is here.
    ///         An `Invalid` outcome pays every share — both sides — at half, which likewise
    ///         sums to `backing`, so a void market returns capital instead of stranding it.
    function redeem() external nonReentrant returns (uint256 payout) {
        (bool finalized, IResolutionOracle.Outcome outcome) = oracle.finalOutcome(marketId);
        if (!finalized) revert MarketNotResolved();

        uint256 y = yesBalance[msg.sender];
        uint256 n = noBalance[msg.sender];

        if (outcome == IResolutionOracle.Outcome.Yes) {
            if (y == 0) revert NothingToRedeem();
            payout = y;
            yesBalance[msg.sender] = 0;
            noBalance[msg.sender] = 0;
            totalYes -= y;
            totalNo -= n;
        } else if (outcome == IResolutionOracle.Outcome.No) {
            if (n == 0) revert NothingToRedeem();
            payout = n;
            yesBalance[msg.sender] = 0;
            noBalance[msg.sender] = 0;
            totalYes -= y;
            totalNo -= n;
        } else {
            // Invalid: both sides pay 0.5, so the market unwinds at cost.
            if (y == 0 && n == 0) revert NothingToRedeem();
            payout = (y + n) / 2;
            yesBalance[msg.sender] = 0;
            noBalance[msg.sender] = 0;
            totalYes -= y;
            totalNo -= n;
        }

        backing -= payout;
        collateral.safeTransfer(msg.sender, payout);

        _assertBacked();
        emit Redeemed(msg.sender, outcome, payout);
    }

    /// @notice The pool's own reserves are redeemed on behalf of LPs after resolution.
    /// @dev    Anyone may call: it only converts pool-held winning shares into collateral
    ///         that LPs then withdraw through `removeFunding`.
    function redeemPoolReserves() external nonReentrant {
        (bool finalized, IResolutionOracle.Outcome outcome) = oracle.finalOutcome(marketId);
        if (!finalized) revert MarketNotResolved();

        uint256 y = yesBalance[address(this)];
        uint256 n = noBalance[address(this)];
        if (y == 0 && n == 0) revert NothingToRedeem();

        uint256 payout;
        if (outcome == IResolutionOracle.Outcome.Yes) {
            payout = y;
        } else if (outcome == IResolutionOracle.Outcome.No) {
            payout = n;
        } else {
            payout = (y + n) / 2;
        }

        yesBalance[address(this)] = 0;
        noBalance[address(this)] = 0;
        totalYes -= y;
        totalNo -= n;
        backing -= payout;

        // Settled proceeds are held as fees-free LP claim; `removeFunding` distributes them.
        feesAccrued += payout;

        _assertBacked();
        emit Redeemed(address(this), outcome, payout);
    }

    // --- Views for the UI -----------------------------------------------------

    /// @notice Collateral currently locked behind outstanding shares.
    function totalCollateralLocked() external view returns (uint256) {
        return backing;
    }

    /// @notice Share of funding that came from the Weesh seed rather than external LPs.
    /// @dev    Basis points. Drives the seeded-vs-organic split on `/liquidity`.
    function seededShareBps() external view returns (uint256) {
        if (totalFunded == 0) return 0;
        return (fundingContributed[seeder] * 10_000) / totalFunded;
    }

    function positionOf(address account)
        external
        view
        returns (uint256 yes, uint256 no, uint256 lp)
    {
        return (yesBalance[account], noBalance[account], lpShares[account]);
    }
}
