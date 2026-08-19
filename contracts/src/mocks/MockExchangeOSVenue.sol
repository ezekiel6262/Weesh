// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IExchangeOSVenue} from "../interfaces/IExchangeOSVenue.sol";

/// @title MockExchangeOSVenue
/// @notice SIMULATED Exchange OS, pending the external deployment window.
///
///         ⚠️  THIS IS NOT OKX EXCHANGE OS. It is a local stand-in that reproduces the
///         mechanics the Exchange OS whitepaper documents, so the Weesh engine can be built
///         and demonstrated end to end against a realistic shape. `isSimulated()` returns
///         true, and the UI reads that flag to label every affected surface.
///
///         Exchange OS published no contract addresses and no integration spec as of
///         2026-08-19 — the whitepaper explicitly holds interfaces and schemas in a
///         non-public Protocol Specification. See docs-content/exchange-os-status.md.
///
/// @dev    What is faithfully modelled (and where it comes from in the whitepaper):
///           · stake-before-deploy, section 3.4 "Venue Creation"
///           · one stake unlocking spot + perps + outcome, "Flexible Staking Mechanism"
///           · Base Slots with hard capacity, "Slots and Listings"
///           · unified margin where the same capital moves across markets, Abstract + 1.2
///
///         What is NOT modelled, because it is unpublished: matching, the TradeZone
///         execution environment, margin-ratio and liquidation formulas, ADL, slot auction
///         mechanics, slashing percentages, and state sync between EVM and TradeZone.
///         Every numeric parameter below is marked UNVERIFIED and is a plausible
///         placeholder, never a claim about real Exchange OS values.
contract MockExchangeOSVenue is IExchangeOSVenue, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Venue {
        address deployer;
        bool exists;
        bool sharedLiquidity;
    }

    struct Slot {
        uint32 total;
        uint32 used;
    }

    IERC20 private immutable _collateral;

    /// @dev UNVERIFIED PARAMETER. The whitepaper requires an OKB stake but publishes no
    ///      amount. Set low so judges can exercise the flow on testnet.
    uint256 public constant MINIMUM_STAKE = 100e18;

    /// @dev UNVERIFIED PARAMETERS. Base Slot allocations are described as "sized to the
    ///      instrument types it deploys" with no published numbers.
    uint32 public constant BASE_SLOTS_SPOT = 8;
    uint32 public constant BASE_SLOTS_PERP = 8;
    uint32 public constant BASE_SLOTS_OUTCOME = 32;

    mapping(address => uint256) private _stakes;
    mapping(address => uint256) private _venueCount;
    mapping(bytes32 => Venue) private _venues;
    mapping(bytes32 => mapping(InstrumentType => Slot)) private _slots;
    mapping(bytes32 => bytes32) private _instrumentVenue;
    mapping(bytes32 => bool) private _instrumentListed;

    // Unified margin: one balance per account, drawn on by every market it funds.
    mapping(address => uint256) private _marginBalance;
    mapping(address => uint256) private _marginAllocated;
    mapping(address => mapping(bytes32 => uint256)) private _marginByInstrument;
    mapping(address => mapping(address => bool)) private _marginOperators;

    error InsufficientStake();
    error VenueAlreadyExists();
    error UnknownVenue();
    error NotVenueDeployer();
    error NoSlotsRemaining();
    error InstrumentAlreadyListed();
    error UnknownInstrument();
    error InsufficientMargin();
    error NotAuthorised();
    error StakeLocked();
    error ZeroAmount();

    constructor(address collateral_) {
        _collateral = IERC20(collateral_);
    }

    // --- Staking --------------------------------------------------------------

    function stake(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        _collateral.safeTransferFrom(msg.sender, address(this), amount);
        _stakes[msg.sender] += amount;
        emit Staked(msg.sender, amount, _stakes[msg.sender]);
    }

    function unstake(uint256 amount) external nonReentrant {
        uint256 current = _stakes[msg.sender];
        if (amount > current) revert InsufficientStake();
        uint256 remaining = current - amount;
        // Stake backing live venues cannot be pulled — it is the economic guarantee.
        if (_venueCount[msg.sender] > 0 && remaining < MINIMUM_STAKE) revert StakeLocked();
        _stakes[msg.sender] = remaining;
        _collateral.safeTransfer(msg.sender, amount);
        emit Unstaked(msg.sender, amount, remaining);
    }

    function stakeOf(address deployer) external view returns (uint256) {
        return _stakes[deployer];
    }

    function minimumStake() external pure returns (uint256) {
        return MINIMUM_STAKE;
    }

    // --- Venues ---------------------------------------------------------------

    function createVenue(bytes32 venueId, InstrumentType[] calldata instrumentTypes, bool sharedLiquidity)
        external
    {
        if (_venues[venueId].exists) revert VenueAlreadyExists();
        if (_stakes[msg.sender] < MINIMUM_STAKE) revert InsufficientStake();

        _venues[venueId] = Venue({deployer: msg.sender, exists: true, sharedLiquidity: sharedLiquidity});
        _venueCount[msg.sender] += 1;

        // One stake, capacity across every instrument type the venue declares.
        for (uint256 i = 0; i < instrumentTypes.length; i++) {
            InstrumentType t = instrumentTypes[i];
            uint32 total = t == InstrumentType.Outcome
                ? BASE_SLOTS_OUTCOME
                : (t == InstrumentType.Perp ? BASE_SLOTS_PERP : BASE_SLOTS_SPOT);
            _slots[venueId][t] = Slot({total: total, used: 0});
        }

        emit VenueCreated(venueId, msg.sender);
    }

    function venueExists(bytes32 venueId) external view returns (bool) {
        return _venues[venueId].exists;
    }

    function venueDeployer(bytes32 venueId) external view returns (address) {
        return _venues[venueId].deployer;
    }

    function slots(bytes32 venueId, InstrumentType instrumentType)
        external
        view
        returns (uint32 total, uint32 used)
    {
        Slot memory s = _slots[venueId][instrumentType];
        return (s.total, s.used);
    }

    function listInstrument(
        bytes32 venueId,
        InstrumentType instrumentType,
        bytes32 instrumentId,
        address /* settlementAsset */
    ) external {
        Venue memory v = _venues[venueId];
        if (!v.exists) revert UnknownVenue();
        if (msg.sender != v.deployer) revert NotVenueDeployer();
        if (_instrumentListed[instrumentId]) revert InstrumentAlreadyListed();

        Slot storage s = _slots[venueId][instrumentType];
        // Base Slot capacity is a hard stop. Slot Auction mechanics are unpublished, so
        // this reverts rather than inventing an auction that does not exist.
        if (s.used >= s.total) revert NoSlotsRemaining();
        s.used += 1;

        _instrumentListed[instrumentId] = true;
        _instrumentVenue[instrumentId] = venueId;

        emit InstrumentListed(venueId, instrumentId, instrumentType);
    }

    function delistInstrument(bytes32 venueId, bytes32 instrumentId) external {
        Venue memory v = _venues[venueId];
        if (!v.exists) revert UnknownVenue();
        if (msg.sender != v.deployer) revert NotVenueDeployer();
        if (!_instrumentListed[instrumentId]) revert UnknownInstrument();

        _instrumentListed[instrumentId] = false;
        delete _instrumentVenue[instrumentId];

        emit InstrumentDelisted(venueId, instrumentId);
    }

    function instrumentVenue(bytes32 instrumentId) external view returns (bytes32) {
        return _instrumentVenue[instrumentId];
    }

    // --- Unified margin -------------------------------------------------------
    // This is the part that matters most to the Weesh pitch. Seed capital lives in one
    // shared balance. Allocating it to a market moves it out; returning it puts it back and
    // makes it immediately reusable by the next market. Capital is never siloed per market.

    function depositMargin(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        _collateral.safeTransferFrom(msg.sender, address(this), amount);
        _marginBalance[msg.sender] += amount;
        emit MarginDeposited(msg.sender, amount);
    }

    function withdrawMargin(uint256 amount) external nonReentrant {
        if (amount > _marginBalance[msg.sender]) revert InsufficientMargin();
        _marginBalance[msg.sender] -= amount;
        _collateral.safeTransfer(msg.sender, amount);
        emit MarginWithdrawn(msg.sender, amount);
    }

    function availableMargin(address account) external view returns (uint256) {
        return _marginBalance[account];
    }

    function allocatedMargin(address account, bytes32 instrumentId) external view returns (uint256) {
        return _marginByInstrument[account][instrumentId];
    }

    function totalAllocatedMargin(address account) external view returns (uint256) {
        return _marginAllocated[account];
    }

    function allocateMargin(address account, bytes32 instrumentId, address to, uint256 amount)
        external
        nonReentrant
    {
        if (msg.sender != account && !_marginOperators[account][msg.sender]) revert NotAuthorised();
        if (amount > _marginBalance[account]) revert InsufficientMargin();

        _marginBalance[account] -= amount;
        _marginAllocated[account] += amount;
        _marginByInstrument[account][instrumentId] += amount;

        _collateral.safeTransfer(to, amount);
        emit MarginAllocated(account, instrumentId, to, amount);
    }

    function returnMargin(address account, bytes32 instrumentId, address from, uint256 amount)
        external
        nonReentrant
    {
        if (msg.sender != account && !_marginOperators[account][msg.sender]) revert NotAuthorised();

        _collateral.safeTransferFrom(from, address(this), amount);

        // Returned capital lands back in the shared balance, free for the next market.
        uint256 outstanding = _marginByInstrument[account][instrumentId];
        uint256 credited = amount > outstanding ? outstanding : amount;
        _marginByInstrument[account][instrumentId] = outstanding - credited;
        _marginAllocated[account] -= credited;
        _marginBalance[account] += amount;

        emit MarginReturned(account, instrumentId, from, amount);
    }

    function setMarginOperator(address operator, bool approved) external {
        _marginOperators[msg.sender][operator] = approved;
    }

    function isMarginOperator(address account, address operator) external view returns (bool) {
        return _marginOperators[account][operator];
    }

    // --- Honesty flag ---------------------------------------------------------

    /// @inheritdoc IExchangeOSVenue
    function isSimulated() external pure returns (bool) {
        return true;
    }

    function collateralToken() external view returns (address) {
        return address(_collateral);
    }
}
