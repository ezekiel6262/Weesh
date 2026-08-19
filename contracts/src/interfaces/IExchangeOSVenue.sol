// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title IExchangeOSVenue
/// @notice The swappable boundary between Weesh and OKX Exchange OS on X Layer.
///
///         Weesh never talks to Exchange OS directly. Everything crosses this interface,
///         so replacing the simulated implementation with real Exchange OS contracts is a
///         one-line deployment change rather than a redesign.
///
/// @dev    STATUS AS OF 2026-08-19: SIMULATED.
///         Exchange OS has no published contract addresses on X Layer testnet or mainnet,
///         and the whitepaper (v1.0, May 2026) explicitly places contract interfaces and
///         schemas out of scope, holding them in a non-public Exchange OS Protocol
///         Specification. See docs-content/exchange-os-status.md for the full verification
///         record and the triggers that should prompt a re-check.
///
///         This interface therefore encodes only mechanics the whitepaper *documents*:
///         stake-before-deploy, one stake unlocking multiple instrument types, Base Slots
///         with auction overflow, protocol-layer unified margin, and deployer-chosen
///         oracles. It deliberately invents no function selectors, risk parameters, or
///         wire formats, because the real ones are unpublished and guessing at them would
///         be fiction presented as integration.
interface IExchangeOSVenue {
    /// @notice Instrument classes Exchange OS supports. Weesh only lists `Outcome`.
    enum InstrumentType {
        Spot,
        Perp,
        Outcome
    }

    event Staked(address indexed deployer, uint256 amount, uint256 totalStake);
    event Unstaked(address indexed deployer, uint256 amount, uint256 totalStake);
    event VenueCreated(bytes32 indexed venueId, address indexed deployer);
    event InstrumentListed(bytes32 indexed venueId, bytes32 indexed instrumentId, InstrumentType instrumentType);
    event InstrumentDelisted(bytes32 indexed venueId, bytes32 indexed instrumentId);
    event MarginDeposited(address indexed account, uint256 amount);
    event MarginWithdrawn(address indexed account, uint256 amount);
    event MarginAllocated(address indexed account, bytes32 indexed instrumentId, address indexed to, uint256 amount);
    event MarginReturned(address indexed account, bytes32 indexed instrumentId, address indexed from, uint256 amount);

    // --- Deployer staking -----------------------------------------------------
    // Whitepaper 3.4: "A deployer must first stake OKB in the X Layer Staking Contract
    // before creating a venue or listing instruments." A single stake unlocks listing
    // across spot, perps, and outcome markets.

    /// @notice Lock deployer stake. Must precede venue creation.
    function stake(uint256 amount) external;

    /// @notice Release deployer stake. Reverts while the stake still backs live venues.
    function unstake(uint256 amount) external;

    /// @notice Stake currently locked by `deployer`.
    function stakeOf(address deployer) external view returns (uint256);

    /// @notice Minimum stake required before a venue may be created.
    function minimumStake() external view returns (uint256);

    // --- Venue lifecycle ------------------------------------------------------

    /// @notice Create a risk-isolated venue for the given instrument types.
    /// @param  sharedLiquidity Whether this venue shares liquidity with other venues or
    ///         stays isolated — a deployer-defined choice under the whitepaper's
    ///         "risk-isolated, deployer-defined venues" model.
    function createVenue(bytes32 venueId, InstrumentType[] calldata instrumentTypes, bool sharedLiquidity)
        external;

    function venueExists(bytes32 venueId) external view returns (bool);

    function venueDeployer(bytes32 venueId) external view returns (address);

    // --- Slots and listings ---------------------------------------------------
    // Whitepaper 3.4: each venue receives a free allocation of Base Slots sized to the
    // instrument types it deploys. Listings beyond that capacity require a Slot Auction.

    /// @notice Base Slot capacity and usage for one instrument type on a venue.
    function slots(bytes32 venueId, InstrumentType instrumentType)
        external
        view
        returns (uint32 total, uint32 used);

    /// @notice List an instrument within Base Slot capacity.
    /// @dev    Reverts once Base Slots are exhausted. Slot Auction mechanics are out of
    ///         scope in the whitepaper, so this interface does not pretend to model them —
    ///         it fails honestly instead of inventing an auction.
    function listInstrument(
        bytes32 venueId,
        InstrumentType instrumentType,
        bytes32 instrumentId,
        address settlementAsset
    ) external;

    function delistInstrument(bytes32 venueId, bytes32 instrumentId) external;

    function instrumentVenue(bytes32 instrumentId) external view returns (bytes32);

    // --- Unified margin -------------------------------------------------------
    // Whitepaper abstract: "Accounts, balances, and margins are unified at the protocol
    // layer. The same capital moves across every market." This is the concrete
    // capital-efficiency claim in the Weesh pitch: seed capital is held once in a shared
    // account and allocated per market on demand, rather than sitting siloed per market.

    /// @notice Deposit collateral into the caller's unified margin account.
    function depositMargin(uint256 amount) external;

    /// @notice Withdraw unallocated collateral from the caller's unified margin account.
    function withdrawMargin(uint256 amount) external;

    /// @notice Collateral in `account`'s unified balance that is not currently allocated.
    function availableMargin(address account) external view returns (uint256);

    /// @notice Collateral `account` has allocated to `instrumentId`.
    function allocatedMargin(address account, bytes32 instrumentId) external view returns (uint256);

    /// @notice Total collateral `account` has allocated across every instrument.
    function totalAllocatedMargin(address account) external view returns (uint256);

    /// @notice Move collateral out of the shared account into a specific market.
    /// @dev    Transfers real collateral to `to` so the receiving OutcomePool is fully
    ///         backed. Callable by the account owner or an operator it has authorised.
    function allocateMargin(address account, bytes32 instrumentId, address to, uint256 amount) external;

    /// @notice Return collateral from a market back into the shared account, freeing it
    ///         for reuse by the next market. This is what makes the capital recycle.
    /// @dev    Pulls `amount` from `from`, which must have approved this contract.
    function returnMargin(address account, bytes32 instrumentId, address from, uint256 amount) external;

    /// @notice Authorise `operator` to allocate and return margin for the caller.
    function setMarginOperator(address operator, bool approved) external;

    function isMarginOperator(address account, address operator) external view returns (bool);

    // --- Honesty flag ---------------------------------------------------------

    /// @notice True when this is the simulated implementation rather than real Exchange OS.
    /// @dev    Surfaced in the UI so the demo can never silently overclaim. When real
    ///         Exchange OS contracts become available, their adapter returns false and the
    ///         "simulated" banners disappear on their own.
    function isSimulated() external view returns (bool);

    /// @notice The ERC20 used for stake and margin (testnet OKB in this build).
    function collateralToken() external view returns (address);
}
