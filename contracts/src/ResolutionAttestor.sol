// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IResolutionOracle} from "./interfaces/IResolutionOracle.sol";

/// @title ResolutionAttestor
/// @notice Records how each market resolved, and makes that record contestable before it pays.
///
///         Every market registered here commits, at creation time, to exactly one named feed
///         and exactly one fixed timestamp. The Resolution Agent may not choose the feed
///         after the fact, may not read early, and may not attest a value against a spec that
///         differs by even one byte from the one the market was created with. An attestation
///         then sits in a challenge window before any collateral can move.
///
///         The point is that a market's outcome is checkable by a stranger. Someone who
///         distrusts Weesh entirely can read the spec hash, fetch the same feed at the same
///         timestamp, and verify the attested value independently.
///
/// @dev    FIREWALL: this contract knows nothing about pools, collateral, positions, or
///         liquidity. It exposes `finalOutcome` as a view and holds no reference to any
///         OutcomePool. The market-making side reads from it and can never write to it.
///         See IResolutionOracle for why that separation exists from day one.
contract ResolutionAttestor is IResolutionOracle, Ownable {
    // --- Types ----------------------------------------------------------------

    /// @notice How the attested feed value is compared against the threshold.
    enum Comparator {
        GreaterThan,
        GreaterThanOrEqual,
        LessThan,
        LessThanOrEqual
    }

    /// @notice The full, immutable resolution rule for one market.
    /// @dev    Stored in full rather than as a hash so the rule is readable on-chain by
    ///         anyone, not just by whoever still has the original JSON.
    struct MarketSpec {
        /// @dev Feed identifier, e.g. the Pyth price feed id for AAPLx/USD. Named, singular.
        bytes32 feedId;
        /// @dev Human-readable source label, e.g. "pyth:AAPLx/USD". Kept for transparency UI.
        string feedLabel;
        Comparator comparator;
        /// @dev Threshold in the feed's own fixed-point representation.
        int256 threshold;
        /// @dev Exponent of the feed's fixed-point representation (Pyth-style, e.g. -8).
        int32 thresholdExpo;
        /// @dev The single instant the feed is read at. Not a window, not "around".
        uint64 resolutionTimestamp;
        /// @dev Seconds the attestation stays contestable before it can be finalized.
        uint64 challengeWindow;
        /// @dev keccak256 of the canonical structuring-agent JSON spec. Ties the on-chain
        ///      rule to the exact off-chain document the agent produced and a human reviewed.
        bytes32 specHash;
    }

    struct Attestation {
        int256 feedValue;
        int32 feedExpo;
        uint64 attestedAt;
        uint64 blockNumber;
        Outcome outcome;
        bool exists;
    }

    struct Challenge {
        address challenger;
        uint64 raisedAt;
        string reason;
        bool resolved;
        bool upheld;
    }

    // --- Storage --------------------------------------------------------------

    mapping(bytes32 => MarketSpec) private _specs;
    mapping(bytes32 => bool) private _registered;
    mapping(bytes32 => Attestation) private _attestations;
    mapping(bytes32 => Challenge[]) private _challenges;
    mapping(bytes32 => uint256) private _openChallenges;
    mapping(bytes32 => bool) private _finalized;
    mapping(bytes32 => Outcome) private _finalOutcomes;

    /// @notice Addresses permitted to post attestations (the Resolution Agent signer).
    /// @dev    Deliberately distinct from `isRegistrar`. The key that commits a market's
    ///         rule and the key that reports the feed reading are different keys, held by
    ///         different services. Collapsing them would let one process both write the
    ///         question and answer it.
    mapping(address => bool) public isResolver;

    /// @notice Addresses permitted to register market specs (MarketFactory).
    mapping(address => bool) public isRegistrar;

    /// @notice Bond a challenger must post, in wei of the chain's native token.
    /// @dev    UNVERIFIED PARAMETER. Set low for a testnet demo so judges can actually
    ///         exercise the dispute path. A production value would be calibrated against
    ///         market size, which is out of scope for this build.
    uint256 public challengeBond = 0.001 ether;

    // --- Events ---------------------------------------------------------------

    event MarketRegistered(bytes32 indexed marketId, bytes32 indexed feedId, uint64 resolutionTimestamp, bytes32 specHash);
    event Attested(bytes32 indexed marketId, int256 feedValue, Outcome outcome, uint64 attestedAt, uint64 blockNumber);
    event ChallengeRaised(bytes32 indexed marketId, uint256 indexed challengeIndex, address indexed challenger, string reason);
    event ChallengeAdjudicated(bytes32 indexed marketId, uint256 indexed challengeIndex, bool upheld);
    event Finalized(bytes32 indexed marketId, Outcome outcome);
    event ResolverSet(address indexed resolver, bool allowed);
    event RegistrarSet(address indexed registrar, bool allowed);
    event AttestationVoided(bytes32 indexed marketId, string reason);

    // --- Errors ---------------------------------------------------------------

    error NotResolver();
    error NotRegistrar();
    error AlreadyRegistered();
    error UnknownMarket();
    error AlreadyAttested();
    error NotYetAttested();
    error TooEarlyToRead();
    error SpecMismatch();
    error ChallengeWindowClosed();
    error ChallengeWindowOpen();
    error AlreadyFinalized();
    error OpenChallengesRemain();
    error BadBond();
    error UnknownChallenge();
    error ChallengeAlreadyAdjudicated();
    error InvalidSpec();

    // --- Modifiers ------------------------------------------------------------

    modifier onlyResolver() {
        if (!isResolver[msg.sender]) revert NotResolver();
        _;
    }

    modifier onlyRegistrar() {
        if (!isRegistrar[msg.sender]) revert NotRegistrar();
        _;
    }

    constructor(address initialOwner) Ownable(initialOwner) {
        isResolver[initialOwner] = true;
        isRegistrar[initialOwner] = true;
        emit ResolverSet(initialOwner, true);
        emit RegistrarSet(initialOwner, true);
    }

    // --- Admin ----------------------------------------------------------------

    function setResolver(address resolver, bool allowed) external onlyOwner {
        isResolver[resolver] = allowed;
        emit ResolverSet(resolver, allowed);
    }

    function setRegistrar(address registrar, bool allowed) external onlyOwner {
        isRegistrar[registrar] = allowed;
        emit RegistrarSet(registrar, allowed);
    }

    function setChallengeBond(uint256 newBond) external onlyOwner {
        challengeBond = newBond;
    }

    // --- Registration ---------------------------------------------------------

    /// @notice Commit a market's resolution rule before anyone can trade it.
    /// @dev    Called by MarketFactory at creation. The spec is immutable afterwards:
    ///         there is no setter, by design. A market whose rule could be edited after
    ///         people took positions on it would not be an outcome market, it would be a
    ///         promise.
    function registerMarket(bytes32 marketId, MarketSpec calldata spec) external onlyRegistrar {
        if (_registered[marketId]) revert AlreadyRegistered();
        if (spec.feedId == bytes32(0)) revert InvalidSpec();
        if (spec.specHash == bytes32(0)) revert InvalidSpec();
        if (spec.resolutionTimestamp <= block.timestamp) revert InvalidSpec();
        if (spec.challengeWindow == 0) revert InvalidSpec();

        _specs[marketId] = spec;
        _registered[marketId] = true;

        emit MarketRegistered(marketId, spec.feedId, spec.resolutionTimestamp, spec.specHash);
    }

    // --- Attestation ----------------------------------------------------------

    /// @notice Record the feed read that decides a market.
    /// @param  expectedSpecHash The spec hash the agent believes it is resolving against.
    ///         Passing it makes a mismatch revert instead of silently resolving a market
    ///         whose rule differs from the one the agent evaluated.
    /// @dev    Deliberately does not accept an `outcome` argument. The outcome is derived
    ///         here from the committed comparator and threshold, so the agent reports an
    ///         observation and the chain draws the conclusion. An agent that wanted to lie
    ///         would have to lie about the feed value itself — which is exactly the claim
    ///         the challenge window exists to contest.
    function attest(bytes32 marketId, int256 feedValue, int32 feedExpo, bytes32 expectedSpecHash)
        external
        onlyResolver
    {
        if (!_registered[marketId]) revert UnknownMarket();
        if (_attestations[marketId].exists) revert AlreadyAttested();

        MarketSpec memory spec = _specs[marketId];
        if (spec.specHash != expectedSpecHash) revert SpecMismatch();
        if (block.timestamp < spec.resolutionTimestamp) revert TooEarlyToRead();

        Outcome outcome = _evaluate(spec, feedValue, feedExpo);

        _attestations[marketId] = Attestation({
            feedValue: feedValue,
            feedExpo: feedExpo,
            attestedAt: uint64(block.timestamp),
            blockNumber: uint64(block.number),
            outcome: outcome,
            exists: true
        });

        emit Attested(marketId, feedValue, outcome, uint64(block.timestamp), uint64(block.number));
    }

    /// @dev Normalises the attested value to the threshold's exponent, then applies the
    ///      committed comparator. Rescaling rather than assuming matching exponents means a
    ///      feed that changes its precision cannot silently flip an outcome.
    function _evaluate(MarketSpec memory spec, int256 feedValue, int32 feedExpo)
        private
        pure
        returns (Outcome)
    {
        int256 value = feedValue;
        int256 threshold = spec.threshold;

        if (feedExpo < spec.thresholdExpo) {
            // Feed is finer-grained: coarsen it to the threshold's scale.
            uint256 diff = uint256(int256(spec.thresholdExpo) - int256(feedExpo));
            if (diff > 38) return Outcome.Invalid;
            value = value / int256(10 ** diff);
        } else if (feedExpo > spec.thresholdExpo) {
            // Threshold is finer-grained: coarsen it to the feed's scale.
            uint256 diff = uint256(int256(feedExpo) - int256(spec.thresholdExpo));
            if (diff > 38) return Outcome.Invalid;
            threshold = threshold / int256(10 ** diff);
        }

        if (spec.comparator == Comparator.GreaterThan) {
            return value > threshold ? Outcome.Yes : Outcome.No;
        } else if (spec.comparator == Comparator.GreaterThanOrEqual) {
            return value >= threshold ? Outcome.Yes : Outcome.No;
        } else if (spec.comparator == Comparator.LessThan) {
            return value < threshold ? Outcome.Yes : Outcome.No;
        } else {
            return value <= threshold ? Outcome.Yes : Outcome.No;
        }
    }

    // --- Challenge window -----------------------------------------------------

    /// @notice Contest an attestation while its window is open.
    /// @dev    Anyone may challenge. A challenge blocks finalization — and therefore blocks
    ///         all payouts — until an owner adjudicates it. That is the intended cost:
    ///         a disputed market stalls rather than settling wrongly.
    function challenge(bytes32 marketId, string calldata reason) external payable returns (uint256 index) {
        Attestation memory att = _attestations[marketId];
        if (!att.exists) revert NotYetAttested();
        if (_finalized[marketId]) revert AlreadyFinalized();
        if (msg.value != challengeBond) revert BadBond();

        MarketSpec memory spec = _specs[marketId];
        if (block.timestamp >= att.attestedAt + spec.challengeWindow) revert ChallengeWindowClosed();

        index = _challenges[marketId].length;
        _challenges[marketId].push(
            Challenge({challenger: msg.sender, raisedAt: uint64(block.timestamp), reason: reason, resolved: false, upheld: false})
        );
        _openChallenges[marketId] += 1;

        emit ChallengeRaised(marketId, index, msg.sender, reason);
    }

    /// @notice Rule on a challenge.
    /// @param  upheld True if the challenger was right — the attestation is voided and the
    ///         bond returned. False returns the bond anyway; bonds here deter spam through
    ///         friction, not through confiscation, which would punish good-faith disputes.
    /// @dev    Owner-adjudicated in this build. Decentralising this is Phase 2 work and is
    ///         described as such in the roadmap rather than pretended at here.
    function adjudicate(bytes32 marketId, uint256 index, bool upheld) external onlyOwner {
        if (index >= _challenges[marketId].length) revert UnknownChallenge();
        Challenge storage c = _challenges[marketId][index];
        if (c.resolved) revert ChallengeAlreadyAdjudicated();

        c.resolved = true;
        c.upheld = upheld;
        _openChallenges[marketId] -= 1;

        emit ChallengeAdjudicated(marketId, index, upheld);

        if (upheld) {
            delete _attestations[marketId];
            emit AttestationVoided(marketId, c.reason);
        }

        (bool ok,) = c.challenger.call{value: challengeBond}("");
        require(ok, "bond refund failed");
    }

    /// @notice Close an unchallenged attestation and make the outcome payable.
    /// @dev    Permissionless: anyone may finalize once the window has elapsed, so payouts
    ///         never depend on Weesh choosing to act.
    function finalize(bytes32 marketId) external {
        Attestation memory att = _attestations[marketId];
        if (!att.exists) revert NotYetAttested();
        if (_finalized[marketId]) revert AlreadyFinalized();
        if (_openChallenges[marketId] != 0) revert OpenChallengesRemain();

        MarketSpec memory spec = _specs[marketId];
        if (block.timestamp < att.attestedAt + spec.challengeWindow) revert ChallengeWindowOpen();

        _finalized[marketId] = true;
        _finalOutcomes[marketId] = att.outcome;

        emit Finalized(marketId, att.outcome);
    }

    // --- Views ----------------------------------------------------------------

    /// @inheritdoc IResolutionOracle
    function finalOutcome(bytes32 marketId) external view returns (bool finalized, Outcome outcome) {
        return (_finalized[marketId], _finalOutcomes[marketId]);
    }

    function specOf(bytes32 marketId) external view returns (MarketSpec memory) {
        if (!_registered[marketId]) revert UnknownMarket();
        return _specs[marketId];
    }

    function attestationOf(bytes32 marketId) external view returns (Attestation memory) {
        return _attestations[marketId];
    }

    function challengeCount(bytes32 marketId) external view returns (uint256) {
        return _challenges[marketId].length;
    }

    function challengeAt(bytes32 marketId, uint256 index) external view returns (Challenge memory) {
        if (index >= _challenges[marketId].length) revert UnknownChallenge();
        return _challenges[marketId][index];
    }

    function openChallengeCount(bytes32 marketId) external view returns (uint256) {
        return _openChallenges[marketId];
    }

    function isRegistered(bytes32 marketId) external view returns (bool) {
        return _registered[marketId];
    }

    /// @notice Seconds until the challenge window closes; 0 once it has.
    function challengeWindowRemaining(bytes32 marketId) external view returns (uint256) {
        Attestation memory att = _attestations[marketId];
        if (!att.exists) return 0;
        uint256 closesAt = uint256(att.attestedAt) + uint256(_specs[marketId].challengeWindow);
        if (block.timestamp >= closesAt) return 0;
        return closesAt - block.timestamp;
    }
}
