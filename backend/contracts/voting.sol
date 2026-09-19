// SPDX-License-Identifier: MIT

pragma solidity 0.8.28;

/// @title Voting: a single-round proposal voting process, restricted by whitelist,
///        with tie-break rounds in case of a tie
/// @author Wladimir Blaise
/// @notice Process driven by the owner: register voters, collect proposals, vote,
///         then tally. If the tally finds several proposals tied for the best score,
///         the session reopens for a new round restricted to the tied proposals, up
///         to MAX_ROUNDS rounds total. If the last round is still tied, the owner
///         picks the winner among the tied proposals.
/// @dev No loop anywhere in this contract: the winning proposal is tracked
///      incrementally by setVote, including across tie-break rounds. Deployed as an
///      EIP-1167 clone by VotingFactory, see initialize and owner's natspec for the clone trap.
contract Voting {

    /// @notice Id of the proposal currently leading the vote, for the ongoing round.
    /// @dev Updated incrementally by setVote, reset to 0 (GENESIS) at each round.
    ///      PACKING: winningProposalID/winningCount/tiedLeadersCount, retyped as uint128/uint64/
    ///      uint64, fit in ONE SINGLE slot; safe by construction, bounded under their caps.
    uint128 public winningProposalID;

    /// @notice Vote count of the leader of the ongoing round (i.e. the counter of
    ///         proposalsArray[winningProposalID] in voteCountsByRound[currentRound]).
    /// @dev Maintained in parallel with winningProposalID by setVote, reset to 0 each round.
    ///      See winningProposalID's natspec for the trio's packing.
    uint64 public winningCount;

    /// @notice Number of DISTINCT proposals currently sharing the best score
    ///         of this round.
    /// @dev 0 with no vote, 1 with an undisputed leader, >1 on a tie; tracks this count without
    ///      ever iterating proposalsArray, since a vote only ever increments a counter by 1.
    ///      Resets to 1 on a new strict leader (setVote), to 0 at each new round.
    uint64 public tiedLeadersCount;

    /// @notice Snapshot of the previous round's winning score, used to filter eligibility
    ///         from round 2 onward (see setVote).
    /// @dev Set by tallyVotes right before incrementing currentRound, unused while
    ///      currentRound == 1. Stays uint256, outside packing: written once per round, never
    ///      on setVote's hot path.
    uint256 public previousWinningCount;

    /// @notice The vote's administrator, the one who drives the whole workflow.
    /// @dev Set once by initialize, never by the constructor (see currentRound); immutable
    ///      afterward, no transferOwnership. PACKING: declared right before currentRound/
    ///      awaitingOwnerTieBreak/workflowStatus, these four fields share ONE SINGLE slot.
    address public owner;

    /// @notice Ongoing voting round, starting at 1.
    /// @dev CLONE TRAP: a clone never executes the constructor, its storage starts at zero;
    ///      hence no `= 1` initializer, set by initialize instead. Used as a key in
    ///      voteCountsByRound and as a reference for Voter.lastVotedRound. Packed with owner.
    uint8 public currentRound;

    /// @notice Strict cap on the number of voting rounds a tie can trigger.
    /// @dev If round MAX_ROUNDS itself ends in a tie, the contract stops trying to
    ///      break it by vote and lets the owner decide via resolveTie (see
    ///      awaitingOwnerTieBreak).
    uint8 public constant MAX_ROUNDS = 3;

    /// @notice True once round MAX_ROUNDS has ended still tied, awaiting
    ///         the owner to call resolveTie.
    /// @dev Deliberately NOT a new WorkflowStatus member: the workflow stays at
    ///      VotingSessionEnded so as not to shift by index every status the frontend
    ///      hardcodes; this bool is the only extra bit of info to read. Packed with owner.
    bool public awaitingOwnerTieBreak;

    /// @notice Maximum number of proposals a single voter may submit.
    /// @dev Cap PER VOTER, not global: a global cap would let the first proposers
    ///      fill the quota and censor those who submit later, which is worse.
    uint8 public constant MAX_PROPOSALS_PER_VOTER = 3;

    /// @notice Maximum length, in bytes, of the message attached to a registration request.
    /// @dev Without a cap, requestRegistration would become an arbitrary publication channel in
    ///      the logs, costly but unbounded. 140 bytes suffice to introduce oneself to the owner.
    uint256 public constant MAX_REQUEST_MESSAGE_LENGTH = 140;

    /// @notice Per-voter state.
    /// @dev Packed into a single 32-byte slot (bool+bool+uint8+uint8+uint224). lastVotedRound
    ///      replaces hasVoted: a voter has voted in the CURRENT round iff lastVotedRound == currentRound,
    ///      which resets "has voted" between rounds at ZERO storage cost, no loop.
    struct Voter {
        bool isRegistered;
        bool hasRequested;
        uint8 proposalsCount;
        uint8 lastVotedRound;
        uint224 votedProposalId;
    }

    /// @notice Memory-only view of a Voter, as exposed to callers of getVoter.
    /// @dev Keeps the already known external ABI (hasVoted is DERIVED, not stored, see getVoter).
    ///      votedProposalId is widened to uint256 with no effect on ABI encoding, which uses
    ///      a 32-byte word regardless of the uint's size anyway.
    struct VoterView {
        bool isRegistered;
        bool hasVoted;
        uint8 proposalsCount;
        uint256 votedProposalId;
    }

    /// @notice MEMORY view of a proposal and its vote count, as exposed by
    ///         getOneProposal. Matches no type stored in storage.
    /// @dev voteCount is rebuilt on call from voteCountsByRound[currentRound][_id], see
    ///      getOneProposal; proposalsArray only stores description (see below).
    struct ProposalView {
        string description;
        uint voteCount;
    }

    /// @notice The steps of the voting process, in the order the owner must chain them.
    enum WorkflowStatus {
        RegisteringVoters,
        ProposalsRegistrationStarted,
        ProposalsRegistrationEnded,
        VotingSessionStarted,
        VotingSessionEnded,
        VotesTallied
    }

    /// @notice Current step of the voting process.
    /// @dev Packed with owner, currentRound and awaitingOwnerTieBreak in the same storage slot,
    ///      see owner's natspec for the packing detail.
    WorkflowStatus public workflowStatus;

    /// @notice Descriptions of all submitted proposals, index 0 being GENESIS.
    /// @dev Stores ONLY description: voteCount is never written here, it lives in
    ///      voteCountsByRound (see below) and is only recombined into a ProposalView struct in
    ///      memory, by getOneProposal. Never resized across rounds (see setVote).
    string[] proposalsArray;

    /// @notice Registry of voters by address.
    mapping(address => Voter) voters;

    /// @notice Vote counters per round, per proposal.
    /// @dev This is what is actually tallied live. Indexing by round gives each
    ///      new round a fresh, zero counter per proposal, at ZERO gas cost and no loop:
    ///      an untouched mapping slot simply reads as 0.
    mapping(uint8 => mapping(uint256 => uint256)) private voteCountsByRound;

    /// @notice Emitted as soon as a voter is whitelisted.
    /// @param voterAddress The address that was registered.
    event VoterRegistered(address indexed voterAddress);

    /// @notice Emitted when an address requests to be registered as a voter.
    /// @dev Grants NO right: addVoter remains the sole entry point into the whitelist. Serves
    ///      as a database for the owner's admin panel, which filters these logs to
    ///      approve each requester with one click.
    /// @param requester The address that requested registration.
    /// @param message Free-form message from the requester to the owner, possibly empty. Never
    ///        stored, only emitted: it lives in the public logs, forever and for everyone, the
    ///        owner can only ignore it, not erase it. Capped by MAX_REQUEST_MESSAGE_LENGTH.
    event RegistrationRequested(address indexed requester, string message);

    /// @notice Emitted each time the owner advances the process.
    /// @param previousStatus The step the workflow was leaving.
    /// @param newStatus The step the workflow reached.
    event WorkflowStatusChange(WorkflowStatus previousStatus, WorkflowStatus newStatus);

    /// @notice Emitted when a new proposal is registered.
    /// @dev description is deliberately NOT indexed: an indexed field only stores its keccak256
    ///      hash, not the string itself, which would prevent the frontend from reading it back
    ///      from the logs. proposer also feeds the "proposals per voter" dashboard.
    /// @param proposalId Index of the new proposal in proposalsArray.
    /// @param proposer Address of the voter who submitted this proposal.
    /// @param description The proposal's text as submitted.
    event ProposalRegistered(uint256 indexed proposalId, address indexed proposer, string description);

    /// @notice Emitted when a whitelisted voter casts their vote.
    /// @param voter Address of the voter.
    /// @param proposalId Id of the proposal voted for.
    event Voted(address indexed voter, uint indexed proposalId);

    /// @notice Emitted when tallyVotes detects a tie and reopens the vote for a new round.
    /// @param round The new currentRound that just started.
    event TieBreakStarted(uint8 round);

    /// @notice Emitted when the owner breaks a tie at round MAX_ROUNDS via resolveTie.
    /// @param proposalId The proposal chosen by the owner as final winner.
    event TieResolvedByOwner(uint256 proposalId);

    /// @notice Emitted when round MAX_ROUNDS still ends tied and the decision
    ///         passes to the owner.
    /// @dev Without this event, the awaitingOwnerTieBreak transition would be invisible in the
    ///      logs: the workflow status does not change, only the flag flips.
    event TieAwaitingOwnerResolution();

    /// @notice Raised when a function reserved to the owner is called by another address.
    error NotTheOwner();

    /// @notice Raised when initialize is called while owner is already set.
    /// @dev owner != address(0) is the witness of an initialization already having occurred,
    ///      both for an already-initialized clone and for a direct call on the implementation
    ///      (see the constructor's natspec).
    error AlreadyInitialized();

    /// @notice Raised when initialize receives address(0) as owner.
    error InvalidOwner();

    /// @notice Raised when requestRegistration is called by an already whitelisted address.
    error VoterAlreadyRegistered();

    /// @notice Raised when requestRegistration is called again by an address that had already
    ///         requested registration.
    error AlreadyRequested();

    /// @notice Raised when the message attached to requestRegistration exceeds
    ///         MAX_REQUEST_MESSAGE_LENGTH bytes.
    error RequestMessageTooLong();

    /// @notice Raised when an unregistered address calls a function reserved to voters.
    error NotAVoter();

    /// @notice Raised when addProposal receives an empty description.
    error EmptyProposal();

    /// @notice Raised when a voter has already submitted MAX_PROPOSALS_PER_VOTER proposals.
    error MaxProposalsPerVoterReached();

    /// @notice Raised when a voter who already voted in the current round calls setVote again.
    error VoterAlreadyVoted();

    /// @notice Raised when setVote targets an id out of proposalsArray's bounds.
    error ProposalNotFound();

    /// @notice Raised when setVote (round >= 2) or resolveTie targets a proposal that was
    ///         not among the tied leaders of the round being resolved.
    error NotATiedProposal();

    /// @notice Raised when a function is called outside the expected workflow step.
    /// @param expected The step the function requires.
    /// @param current The step actually in progress.
    error WrongWorkflowStatus(WorkflowStatus expected, WorkflowStatus current);

    /// @notice Raised when tallyVotes is called while a tie at round MAX_ROUNDS is
    ///         already awaiting resolveTie.
    error TieBreakPendingOwnerResolution();

    /// @notice Raised when resolveTie is called while no tie-break is pending.
    error NoTieToResolve();

    /// @notice Dead address used as owner of the implementation, never a real vote.
    address constant IMPLEMENTATION_OWNER = 0x000000000000000000000000000000000000dEaD;

    /// @dev Restricts a function to the vote's owner.
    modifier onlyOwner() {
        if (msg.sender != owner) revert NotTheOwner();
        _;
    }

    /// @dev Restricts a function to a precise workflow step, placed AFTER onlyOwner/
    ///      onlyVoters in the modifier list to preserve their revert priority.
    modifier atStatus(WorkflowStatus expected) {
        if (workflowStatus != expected) revert WrongWorkflowStatus(expected, workflowStatus);
        _;
    }

    /// @notice Deploys the IMPLEMENTATION, never a vote usable directly.
    /// @dev owner is set to a dead address (IMPLEMENTATION_OWNER) rather than address(0), which
    ///      would leave initialize callable on the implementation itself (the
    ///      AlreadyInitialized guard only bites if owner is already non-zero), or to the deployer.
    constructor() {
        owner = IMPLEMENTATION_OWNER;
    }

    /// @notice Initializes a clone freshly deployed by VotingFactory: sets its owner and sets
    ///         the state the constructor used to set beforehand.
    /// @dev CLONE TRAP (see currentRound): replaces the constructor, which a clone never
    ///      executes, for owner and currentRound = 1. Callable only once: AlreadyInitialized
    ///      blocks front-running of VotingFactory.createVoting and any later re-call.
    /// @param _owner Address that becomes this vote's administrator.
    function initialize(address _owner) external {
        if (owner != address(0)) revert AlreadyInitialized();
        if (_owner == address(0)) revert InvalidOwner();
        owner = _owner;
        currentRound = 1;
    }

    /// @dev Restricts a function to addresses registered via addVoter.
    modifier onlyVoters() {
        if (!voters[msg.sender].isRegistered) revert NotAVoter();
        _;
    }

    // ::::::::::::: GETTERS ::::::::::::: //

    /// @notice Reads a voter's stored state.
    /// @dev hasVoted is DERIVED, not stored: true iff lastVotedRound == currentRound (see
    ///      Voter's natspec for the free per-round reset this allows).
    /// @param _addr Address to query.
    /// @return A VoterView struct exposing the familiar shape { isRegistered, hasVoted,
    ///         proposalsCount, votedProposalId }.
    function getVoter(address _addr) external onlyVoters view returns (VoterView memory) {
        Voter storage voter = voters[_addr];
        return VoterView({
            isRegistered: voter.isRegistered,
            hasVoted: voter.lastVotedRound == currentRound,
            proposalsCount: voter.proposalsCount,
            votedProposalId: voter.votedProposalId
        });
    }

    /// @notice Reads a proposal, with its vote count for the CURRENT round.
    /// @dev voteCount is rebuilt in memory from voteCountsByRound[currentRound][_id];
    ///      proposalsArray only stores the description (see its natspec).
    /// @param _id Index in proposalsArray.
    /// @return The ProposalView struct at this index, voteCount reflecting the ongoing round.
    function getOneProposal(uint _id) external onlyVoters view returns (ProposalView memory) {
        return ProposalView({
            description: proposalsArray[_id],
            voteCount: voteCountsByRound[currentRound][_id]
        });
    }

    // ::::::::::::: REGISTRATION ::::::::::::: //

    /// @notice Whitelists an address as a voter.
    /// @dev Reserved to the owner, and only while the workflow is at RegisteringVoters.
    /// @param _addr Address to register.
    function addVoter(address _addr) external onlyOwner atStatus(WorkflowStatus.RegisteringVoters) {
        if (voters[_addr].isRegistered) revert VoterAlreadyRegistered();

        voters[_addr].isRegistered = true;
        emit VoterRegistered(_addr);
    }

    /// @notice Signals to the owner that an address wishes to be registered as a voter.
    /// @dev Callable by ANYONE; still grants NO right (see RegistrationRequested).
    ///      hasRequested (packed in Voter) serves as storage anti-spam: without it an address
    ///      could re-emit the event indefinitely and pollute the owner's logs.
    /// @param _message Free-form message to the owner, possibly empty, capped at
    ///        MAX_REQUEST_MESSAGE_LENGTH bytes (see RegistrationRequested's natspec).
    function requestRegistration(string calldata _message) external atStatus(WorkflowStatus.RegisteringVoters) {
        if (voters[msg.sender].isRegistered) revert VoterAlreadyRegistered();
        if (voters[msg.sender].hasRequested) revert AlreadyRequested();
        if (bytes(_message).length > MAX_REQUEST_MESSAGE_LENGTH) revert RequestMessageTooLong();

        voters[msg.sender].hasRequested = true;
        emit RegistrationRequested(msg.sender, _message);
    }

    // ::::::::::::: PROPOSAL ::::::::::::: //

    /// @notice Submits a new proposal.
    /// @dev Reverts if the description is empty, or if the caller has already reached
    ///      MAX_PROPOSALS_PER_VOTER (a per-voter cap only, see this constant's natspec
    ///      for why there is deliberately no global cap).
    /// @param _desc The proposal's text.
    function addProposal(string calldata _desc)
        external
        onlyVoters
        atStatus(WorkflowStatus.ProposalsRegistrationStarted)
    {
        if (bytes(_desc).length == 0) revert EmptyProposal();

        Voter storage voter = voters[msg.sender];
        if (voter.proposalsCount >= MAX_PROPOSALS_PER_VOTER) revert MaxProposalsPerVoterReached();
        voter.proposalsCount++;

        proposalsArray.push(_desc);
        emit ProposalRegistered(proposalsArray.length - 1, msg.sender, _desc);
    }

    // ::::::::::::: VOTE ::::::::::::: //

    /// @notice Casts the caller's vote for a proposal, for the ongoing round.
    /// @dev Maintains winningProposalID/winningCount/tiedLeadersCount incrementally: a strict
    ///      overtake resets tiedLeadersCount to 1, a tie increments it. From round 2 onward,
    ///      only proposals tied in the PREVIOUS round are votable (O(1) test).
    /// @param _id Index in proposalsArray of the voted proposal.
    function setVote(uint _id) external onlyVoters atStatus(WorkflowStatus.VotingSessionStarted) {
        Voter storage voter = voters[msg.sender];
        if (voter.lastVotedRound == currentRound) revert VoterAlreadyVoted();
        if (_id >= proposalsArray.length) revert ProposalNotFound();
        if (currentRound >= 2 && !_isTiedLeader(currentRound - 1, _id, previousWinningCount)) {
            revert NotATiedProposal();
        }

        voter.votedProposalId = uint224(_id);
        voter.lastVotedRound = currentRound;

        uint256 newCount = ++voteCountsByRound[currentRound][_id];

        if (newCount > winningCount) {
            winningProposalID = uint128(_id);
            winningCount = uint64(newCount);
            tiedLeadersCount = 1;
        } else if (newCount == winningCount) {
            tiedLeadersCount++;
        }

        emit Voted(msg.sender, _id);
    }

    // ::::::::::::: STATE ::::::::::::: //

    /// @notice Opens the proposal registration phase and seeds the GENESIS proposal.
    /// @dev The GENESIS proposal is added at index 0 without emitting ProposalRegistered, by
    ///      design: the frontend relies on its silence.
    function startProposalsRegistering() external onlyOwner atStatus(WorkflowStatus.RegisteringVoters) {
        proposalsArray.push("GENESIS");
        _changeStatus(WorkflowStatus.ProposalsRegistrationStarted);
    }

    /// @notice Closes the proposal registration phase.
    function endProposalsRegistering() external onlyOwner atStatus(WorkflowStatus.ProposalsRegistrationStarted) {
        _changeStatus(WorkflowStatus.ProposalsRegistrationEnded);
    }

    /// @notice Opens the voting session.
    function startVotingSession() external onlyOwner atStatus(WorkflowStatus.ProposalsRegistrationEnded) {
        _changeStatus(WorkflowStatus.VotingSessionStarted);
    }

    /// @notice Closes the voting session.
    function endVotingSession() external onlyOwner atStatus(WorkflowStatus.VotingSessionStarted) {
        _changeStatus(WorkflowStatus.VotingSessionEnded);
    }

    /// @notice Finalizes the process, or reopens the vote for a tie-break round, or hands
    ///         the decision to the owner if round MAX_ROUNDS is still tied.
    /// @dev Pure status/counter transition, no loop: tiedLeadersCount <= 1 (zero votes
    ///      included) finalizes to VotesTallied; > 1 with rounds remaining reopens a round; > 1
    ///      at round MAX_ROUNDS hands off to the owner via awaitingOwnerTieBreak.
    function tallyVotes() external onlyOwner atStatus(WorkflowStatus.VotingSessionEnded) {
        if (awaitingOwnerTieBreak) revert TieBreakPendingOwnerResolution();

        if (tiedLeadersCount <= 1) {
            _changeStatus(WorkflowStatus.VotesTallied);
        } else if (currentRound < MAX_ROUNDS) {
            previousWinningCount = winningCount;
            currentRound++;
            winningProposalID = 0;
            winningCount = 0;
            tiedLeadersCount = 0;
            emit TieBreakStarted(currentRound);
            _changeStatus(WorkflowStatus.VotingSessionStarted);
        } else {
            awaitingOwnerTieBreak = true;
            emit TieAwaitingOwnerResolution();
        }
    }

    /// @notice Lets the owner pick the final winner when round MAX_ROUNDS is still
    ///         tied.
    /// @dev Callable only if awaitingOwnerTieBreak is true. _id must satisfy
    ///      voteCountsByRound[currentRound][_id] == winningCount, which tallyVotes left intact.
    ///      Narrowed to uint128 on write, safe by construction (see winningProposalID).
    /// @param _id Proposal id chosen by the owner among the tied leaders.
    function resolveTie(uint256 _id) external onlyOwner {
        if (!awaitingOwnerTieBreak) revert NoTieToResolve();
        if (_id >= proposalsArray.length) revert ProposalNotFound();
        if (!_isTiedLeader(currentRound, _id, winningCount)) revert NotATiedProposal();

        winningProposalID = uint128(_id);
        awaitingOwnerTieBreak = false;

        emit TieResolvedByOwner(_id);
        _changeStatus(WorkflowStatus.VotesTallied);
    }

    // ::::::::::::: INTERNAL ::::::::::::: //

    /// @dev Transitions workflowStatus and emits WorkflowStatusChange(previous, new).
    /// @param to New step to write.
    function _changeStatus(WorkflowStatus to) internal {
        WorkflowStatus previous = workflowStatus;
        workflowStatus = to;
        emit WorkflowStatusChange(previous, to);
    }

    /// @dev Checks whether a proposal shared the reference score at the given round, without
    ///      iterating proposalsArray (see tiedLeadersCount's natspec).
    /// @return True if voteCountsByRound[round][_id] == refCount.
    function _isTiedLeader(uint8 round, uint256 _id, uint256 refCount) internal view returns (bool) {
        return voteCountsByRound[round][_id] == refCount;
    }
}
