// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IExchangeOSVenue} from "./interfaces/IExchangeOSVenue.sol";
import {ResolutionAttestor} from "./ResolutionAttestor.sol";
import {OutcomePool} from "./OutcomePool.sol";

/// @title MarketFactory
/// @notice Turns a validated Structuring Agent spec into a live market: commits the
///         resolution rule, claims a listing slot on the venue, deploys the collateral pool,
///         and releases seed capital from unified margin.
///
///         The `human_review_required` flag the agent emits is enforced here, on-chain. A
///         market carrying that flag physically cannot be deployed until a reviewer key
///         approves it — not a disabled button, not a warning banner. If the agent is unsure
///         about a market, the chain refuses to list it.
///
/// @dev    ROLE SEPARATION (Section 6 of the brief). This contract holds the attestor's
///         `registrar` role, letting it commit a market's rule at creation. It does NOT hold
///         the `resolver` role, so it can never attest an outcome. It also never holds LP
///         shares: seed capital is allocated out of unified margin directly to the
///         `liquidityOperator`, which is a separate service with its own key that calls
///         `addFunding` itself. So the process that writes the question cannot answer it,
///         and the process that holds inventory cannot do either.
contract MarketFactory is Ownable {
    using SafeERC20 for IERC20;

    // --- Types ----------------------------------------------------------------

    enum Status {
        None,
        PendingReview,
        Approved,
        Rejected,
        Deployed
    }

    struct Proposal {
        bytes32 marketId;
        uint256 liquiditySeed;
        uint16 feeBps;
        bool humanReviewRequired;
        Status status;
        address proposer;
        uint64 proposedAt;
        address pool;
        string category;
        string question;
    }

    // --- Storage --------------------------------------------------------------

    IExchangeOSVenue public immutable venue;
    ResolutionAttestor public immutable attestor;
    address public immutable collateral;

    /// @notice Venue this factory lists outcome markets on.
    bytes32 public venueId;

    /// @notice Account holding the shared unified-margin balance that seeds markets.
    address public treasury;

    /// @notice The market-making service that receives seed capital and provides it as
    ///         liquidity. Separate key, separate process from structuring and resolution.
    address public liquidityOperator;

    mapping(address => bool) public isStructurer;
    mapping(address => bool) public isReviewer;

    mapping(bytes32 => Proposal) private _proposals;
    mapping(bytes32 => ResolutionAttestor.MarketSpec) private _specs;
    mapping(bytes32 => string) public rejectionReason;
    bytes32[] private _marketIds;

    // --- Events ---------------------------------------------------------------

    event MarketProposed(bytes32 indexed marketId, address indexed proposer, bool humanReviewRequired, Status status);
    event MarketApproved(bytes32 indexed marketId, address indexed reviewer);
    event MarketRejected(bytes32 indexed marketId, address indexed reviewer, string reason);
    event MarketDeployed(bytes32 indexed marketId, address indexed pool, uint256 liquiditySeed);
    event SeedAllocated(bytes32 indexed marketId, address indexed to, uint256 amount);
    event StructurerSet(address indexed account, bool allowed);
    event ReviewerSet(address indexed account, bool allowed);
    event VenueConfigured(bytes32 indexed venueId, address treasury, address liquidityOperator);

    // --- Errors ---------------------------------------------------------------

    error NotStructurer();
    error NotReviewer();
    error AlreadyProposed();
    error UnknownProposal();
    error NotApproved();
    error AwaitingHumanReview();
    error AlreadyDeployed();
    error VenueNotConfigured();
    error ZeroSeed();

    modifier onlyStructurer() {
        if (!isStructurer[msg.sender]) revert NotStructurer();
        _;
    }

    modifier onlyReviewer() {
        if (!isReviewer[msg.sender]) revert NotReviewer();
        _;
    }

    constructor(address venue_, address attestor_, address initialOwner) Ownable(initialOwner) {
        venue = IExchangeOSVenue(venue_);
        attestor = ResolutionAttestor(attestor_);
        collateral = IExchangeOSVenue(venue_).collateralToken();

        isStructurer[initialOwner] = true;
        isReviewer[initialOwner] = true;
        emit StructurerSet(initialOwner, true);
        emit ReviewerSet(initialOwner, true);
    }

    // --- Admin ----------------------------------------------------------------

    /// @notice Stake OKB and create the Weesh venue, with this factory as the deployer.
    /// @dev    Exchange OS ties listing rights to whoever staked, so the factory must hold
    ///         the stake itself in order to claim Base Slots for each new market. Called
    ///         once at setup; `stakeAmount` is pulled from the caller.
    /// @param  sharedLiquidity True so seed capital can work across every market this venue
    ///         lists rather than sitting siloed per market — the capital-efficiency claim.
    function bootstrapVenue(bytes32 venueId_, uint256 stakeAmount, bool sharedLiquidity) external onlyOwner {
        IERC20(collateral).safeTransferFrom(msg.sender, address(this), stakeAmount);
        IERC20(collateral).forceApprove(address(venue), stakeAmount);
        venue.stake(stakeAmount);

        IExchangeOSVenue.InstrumentType[] memory types = new IExchangeOSVenue.InstrumentType[](1);
        types[0] = IExchangeOSVenue.InstrumentType.Outcome;
        venue.createVenue(venueId_, types, sharedLiquidity);

        venueId = venueId_;
        emit VenueConfigured(venueId_, treasury, liquidityOperator);
    }

    function configureVenue(bytes32 venueId_, address treasury_, address liquidityOperator_) external onlyOwner {
        venueId = venueId_;
        treasury = treasury_;
        liquidityOperator = liquidityOperator_;
        emit VenueConfigured(venueId_, treasury_, liquidityOperator_);
    }

    function setStructurer(address account, bool allowed) external onlyOwner {
        isStructurer[account] = allowed;
        emit StructurerSet(account, allowed);
    }

    function setReviewer(address account, bool allowed) external onlyOwner {
        isReviewer[account] = allowed;
        emit ReviewerSet(account, allowed);
    }

    // --- Proposal -------------------------------------------------------------

    /// @notice Submit a validated agent spec as a candidate market.
    /// @param  humanReviewRequired Straight from the Structuring Agent's output. When true,
    ///         the proposal parks in `PendingReview` and `deployMarket` reverts until a
    ///         reviewer clears it.
    function proposeMarket(
        bytes32 marketId,
        ResolutionAttestor.MarketSpec calldata spec,
        uint256 liquiditySeed,
        uint16 feeBps,
        bool humanReviewRequired,
        string calldata category,
        string calldata question
    ) external onlyStructurer returns (Status status) {
        if (_proposals[marketId].status != Status.None) revert AlreadyProposed();
        if (liquiditySeed == 0) revert ZeroSeed();

        status = humanReviewRequired ? Status.PendingReview : Status.Approved;

        _proposals[marketId] = Proposal({
            marketId: marketId,
            liquiditySeed: liquiditySeed,
            feeBps: feeBps,
            humanReviewRequired: humanReviewRequired,
            status: status,
            proposer: msg.sender,
            proposedAt: uint64(block.timestamp),
            pool: address(0),
            category: category,
            question: question
        });
        _specs[marketId] = spec;
        _marketIds.push(marketId);

        emit MarketProposed(marketId, msg.sender, humanReviewRequired, status);
    }

    /// @notice Clear a flagged market for deployment.
    function approveMarket(bytes32 marketId) external onlyReviewer {
        Proposal storage p = _proposals[marketId];
        if (p.status == Status.None) revert UnknownProposal();
        if (p.status == Status.Deployed) revert AlreadyDeployed();

        p.status = Status.Approved;
        emit MarketApproved(marketId, msg.sender);
    }

    /// @notice Refuse a flagged market. Terminal — a rejected spec cannot be revived, only
    ///         resubmitted as a new one, so the audit trail keeps the refusal.
    function rejectMarket(bytes32 marketId, string calldata reason) external onlyReviewer {
        Proposal storage p = _proposals[marketId];
        if (p.status == Status.None) revert UnknownProposal();
        if (p.status == Status.Deployed) revert AlreadyDeployed();

        p.status = Status.Rejected;
        rejectionReason[marketId] = reason;
        emit MarketRejected(marketId, msg.sender, reason);
    }

    // --- Deployment -----------------------------------------------------------

    /// @notice Commit the rule, take a listing slot, deploy the pool, release the seed.
    /// @dev    The ordering is deliberate: the resolution rule is registered on the attestor
    ///         *before* the pool exists, so there is no window in which a market can hold
    ///         collateral without an immutable rule for how it settles.
    function deployMarket(bytes32 marketId) external onlyStructurer returns (address pool) {
        Proposal storage p = _proposals[marketId];
        if (p.status == Status.None) revert UnknownProposal();
        if (p.status == Status.Deployed) revert AlreadyDeployed();
        if (p.status == Status.PendingReview) revert AwaitingHumanReview();
        if (p.status != Status.Approved) revert NotApproved();
        if (venueId == bytes32(0) || liquidityOperator == address(0)) revert VenueNotConfigured();

        // 1. Commit the resolution rule. Immutable from here on.
        attestor.registerMarket(marketId, _specs[marketId]);

        // 2. Claim a Base Slot on the venue.
        venue.listInstrument(venueId, IExchangeOSVenue.InstrumentType.Outcome, marketId, collateral);

        // 3. Deploy the collateral pool, pointed at the attestor as a read-only oracle.
        pool = address(
            new OutcomePool(collateral, address(attestor), marketId, liquidityOperator, p.feeBps)
        );

        p.pool = pool;
        p.status = Status.Deployed;

        // 4. Draw the seed out of shared unified margin and hand it to the liquidity
        //    service. The factory never holds the position itself — the liquidity service
        //    calls addFunding with its own key.
        venue.allocateMargin(treasury, marketId, liquidityOperator, p.liquiditySeed);

        emit SeedAllocated(marketId, liquidityOperator, p.liquiditySeed);
        emit MarketDeployed(marketId, pool, p.liquiditySeed);
    }

    // --- Views ----------------------------------------------------------------

    function proposalOf(bytes32 marketId) external view returns (Proposal memory) {
        return _proposals[marketId];
    }

    function specOf(bytes32 marketId) external view returns (ResolutionAttestor.MarketSpec memory) {
        return _specs[marketId];
    }

    function marketCount() external view returns (uint256) {
        return _marketIds.length;
    }

    function marketIdAt(uint256 index) external view returns (bytes32) {
        return _marketIds[index];
    }

    function allMarketIds() external view returns (bytes32[] memory) {
        return _marketIds;
    }

    /// @notice Markets currently blocked awaiting a human decision.
    /// @dev    Drives the review queue in the UI. If this is non-empty, the agent has
    ///         flagged something and no amount of clicking will list it until someone looks.
    function pendingReviewIds() external view returns (bytes32[] memory ids) {
        uint256 n;
        for (uint256 i = 0; i < _marketIds.length; i++) {
            if (_proposals[_marketIds[i]].status == Status.PendingReview) n++;
        }
        ids = new bytes32[](n);
        uint256 j;
        for (uint256 i = 0; i < _marketIds.length; i++) {
            if (_proposals[_marketIds[i]].status == Status.PendingReview) {
                ids[j++] = _marketIds[i];
            }
        }
    }
}
