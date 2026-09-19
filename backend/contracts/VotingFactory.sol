// SPDX-License-Identifier: MIT

pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Voting} from "./voting.sol";

/// @title VotingFactory - deploys Voting instances as EIP-1167 clones
/// @author Wladimir Blaise
/// @notice Single entry point to create a new vote: createVoting deploys a minimal
///         clone of Voting and initializes it atomically with the caller as owner.
/// @dev Permissionless and deliberately WITHOUT owner: the factory holds no funds, has
///      no mutable parameter, and only deploys clones pointing to an immutable
///      implementation. An owner would add attack surface with no benefit.
contract VotingFactory {
    /// @notice Address of the Voting implementation all clones delegate to.
    /// @dev immutable: written into bytecode rather than storage, so no setter, no
    ///      slot to corrupt after deployment.
    address public immutable implementation;

    /// @notice True for any clone address actually created by this factory.
    /// @dev Frontend anti-phishing guard: a /vote/[address] URL is a legitimate vote
    ///      only if isFromFactory[address] is true, which excludes any Voting contract
    ///      deployed (or cloned) outside this factory.
    mapping(address => bool) public isFromFactory;

    /// @notice Maximum length, in bytes, of the optional subject attached to vote creation.
    /// @dev Same discipline as MAX_REQUEST_MESSAGE_LENGTH on the Voting side: without a
    ///      cap, subject would become an arbitrary publication channel in the logs.
    uint256 public constant MAX_SUBJECT_LENGTH = 140;

    /// @notice Raised when subject exceeds MAX_SUBJECT_LENGTH bytes.
    error SubjectTooLong();

    /// @notice Emitted on every new vote created.
    /// @dev This log's blockNumber serves as deploymentBlock for the frontend's getLogs
    ///      on the created clone. subject is deliberately NOT indexed (an indexed field
    ///      only stores its hash) nor written to storage: it lives only in this log, free.
    /// @param voting Address of the newly deployed Voting clone.
    /// @param owner Address that administers this vote (the caller of createVoting).
    /// @param subject Free-form vote title, possibly empty, capped at
    ///        MAX_SUBJECT_LENGTH bytes.
    event VotingCreated(address indexed voting, address indexed owner, string subject);

    /// @notice Deploys the Voting implementation all future clones will delegate to.
    /// @dev The factory deploys the implementation itself rather than receiving it as an
    ///      argument: a single Ignition module suffices, no risk of wiring an unrelated one.
    constructor() {
        implementation = address(new Voting());
    }

    /// @notice Creates a new vote: deploys a Voting clone and hands it to the caller.
    /// @dev Clone and initialize(msg.sender) execute in the SAME transaction: no
    ///      front-running window exists between deployment and takeover (see
    ///      AlreadyInitialized on the Voting side). subject is optional, never stored.
    /// @param subject Free-form vote title, possibly empty, capped at
    ///        MAX_SUBJECT_LENGTH bytes.
    /// @return voting Address of the newly created and initialized Voting clone.
    function createVoting(string calldata subject) external returns (address voting) {
        if (bytes(subject).length > MAX_SUBJECT_LENGTH) revert SubjectTooLong();

        voting = Clones.clone(implementation);
        Voting(voting).initialize(msg.sender);

        isFromFactory[voting] = true;
        emit VotingCreated(voting, msg.sender, subject);
    }
}
