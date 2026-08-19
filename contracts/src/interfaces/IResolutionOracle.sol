// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title IResolutionOracle
/// @notice The one-way, read-only window through which market-making logic learns an outcome.
///
/// @dev    THIS INTERFACE IS THE FIREWALL.
///
///         Section 6 of the build brief requires resolution logic and liquidity /
///         market-making logic to stay fully separate, with no shared internal state, from
///         day one — because retrofitting that boundary once third-party agents are trading
///         is far riskier than building with it.
///
///         On-chain, that separation is enforced structurally: `OutcomePool` holds only an
///         `IResolutionOracle` reference and may only call `view` functions on it. There is
///         no callback, no shared storage, and no path by which a pool can influence what
///         gets attested. The resolver cannot read pool state either — `ResolutionAttestor`
///         has no knowledge of pools at all.
///
///         Off-chain, the same boundary exists between the resolution service and the
///         liquidity service, which share a database only through append-only reads.
interface IResolutionOracle {
    enum Outcome {
        Unresolved,
        Yes,
        No,
        Invalid
    }

    /// @notice Final, challenge-window-cleared outcome for a market.
    /// @return finalized True only once the challenge window has closed unchallenged and
    ///         the outcome can never change. Pools must refuse to pay out until this is true.
    /// @return outcome The settled outcome.
    function finalOutcome(bytes32 marketId) external view returns (bool finalized, Outcome outcome);
}
