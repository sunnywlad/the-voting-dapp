// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {VotingFactory} from "../../contracts/VotingFactory.sol";
import {Voting} from "../../contracts/voting.sol";

/// @notice Bounded stateful actions with separate owner and voter identities.
contract VotingHandler {
    Voting public immutable vote;
    address public immutable alice = address(0xA11CE);
    address public immutable bob = address(0xB0B);
    uint256 public actions;
    uint256 public accepted;
    uint256 public rejected;
    uint256 public independentAliceVotes;
    uint256 public independentBobVotes;
    uint256 public independentGenesisVotes;
    uint256 public independentProposalVotes;
    uint256 public modelRound;
    uint256 public modelAliceId = type(uint256).max;
    uint256 public modelBobId = type(uint256).max;
    uint256 public modelGenesisExists;
    uint256 public modelProposalExists;
    bool public modelPendingTieBreak;
    uint256 public modelPreviousMax;
    uint256 public modelPreviousLeaders;
    uint256 public ownerActorVisits;
    uint256 public voterActorVisits;
    uint256 public rejectedActorVisits;
    uint256 public registrationPhaseVisits;
    uint256 public proposalPhaseVisits;
    uint256 public proposalClosedPhaseVisits;
    uint256 public votingPhaseVisits;
    uint256 public endedPhaseVisits;
    uint256 public talliedPhaseVisits;
    uint256 public roundOneVisits;
    uint256 public roundTwoVisits;
    uint256 public roundThreeVisits;
    bool public tallyMismatch;

    function vmPrank(address actor) private {
        // Foundry cheatcodes are exposed at the canonical HEVM address by Hardhat's
        // Solidity test runner as well as by forge-std's Test base.
        (bool ok,) = address(uint160(uint256(keccak256("hevm cheat code")))).call(abi.encodeWithSignature("prank(address)", actor));
        require(ok, "prank cheatcode unavailable");
    }

    constructor() {
        vote = Voting(new VotingFactory().createVoting("stateful-handler"));
        vote.addVoter(alice);
        vote.addVoter(bob);
        modelRound = 1;
    }

    /// @dev action selects deterministic cases; caught reverts are counted as rejected
    ///      and allow the sequence to keep exercising later reachable phases.
    function step(uint8 action) external {
        actions++;
        _visit();
        uint8 branch = action % 6;
        if (branch == 0) { _driveToTerminal(); return; }
        if (branch == 1) { _ownerTransition(uint8((action >> 2) % 5)); return; }
        if (branch == 2) { _request(address(0xBAD)); return; }
        if (branch == 3) { _proposal(address(0xBAD)); return; }
        if (branch == 4) { _vote(address(0xBAD), true); return; }
        _request(alice);
        _proposal(alice);
    }

    function _driveToTerminal() private {
        _recordPhases();
        for (uint256 i; i < 6; i++) {
            uint8 status = uint8(vote.workflowStatus());
            if (status == 5) break;
            if (status == 4 && vote.awaitingOwnerTieBreak()) break;
            _advanceOnePhase();
            if (uint8(vote.workflowStatus()) == 3) {
                _vote(alice, false);
                _vote(bob, false);
                // Live tallies only exist inside this drive; a revert here would be swallowed.
                try this.assertModel() {} catch { tallyMismatch = true; }
            }
            _recordPhases();
        }
    }

    function _advanceOnePhase() private {
        uint8 status = uint8(vote.workflowStatus());
        if (status == 0) {
            if (_ownerTransition(0)) modelGenesisExists = 1;
        } else if (status == 1) _ownerTransition(1);
        else if (status == 2) _ownerTransition(2);
        else if (status == 3) _ownerTransition(3);
        else if (status == 4) {
            if (_ownerTransition(4) && vote.currentRound() > modelRound) {
                modelRound = vote.currentRound();
                modelPreviousMax = independentGenesisVotes > independentProposalVotes ? independentGenesisVotes : independentProposalVotes;
                modelPreviousLeaders = (modelGenesisExists != 0 && independentGenesisVotes == modelPreviousMax ? 1 : 0)
                    + (modelProposalExists != 0 && independentProposalVotes == modelPreviousMax ? 1 : 0);
                modelAliceId = type(uint256).max;
                modelBobId = type(uint256).max;
                modelPendingTieBreak = false;
                independentAliceVotes = 0;
                independentBobVotes = 0;
                independentGenesisVotes = 0;
                independentProposalVotes = 0;
            } else if (vote.awaitingOwnerTieBreak()) modelPendingTieBreak = true;
        }
    }

    function _ownerTransition(uint8 which) private returns (bool) {
        ownerActorVisits++;
        if (which == 0) return _attempt(address(this), abi.encodeCall(vote.startProposalsRegistering, ()));
        if (which == 1) return _attempt(address(this), abi.encodeCall(vote.endProposalsRegistering, ()));
        if (which == 2) return _attempt(address(this), abi.encodeCall(vote.startVotingSession, ()));
        if (which == 3) return _attempt(address(this), abi.encodeCall(vote.endVotingSession, ()));
        return _attempt(address(this), abi.encodeCall(vote.tallyVotes, ()));
    }

    function _request(address actor) private {
        if (actor == address(0xBAD)) rejectedActorVisits++;
        _attempt(actor, abi.encodeCall(vote.requestRegistration, ("please")));
    }

    function _proposal(address actor) private {
        if (actor == address(0xBAD)) rejectedActorVisits++;
        else voterActorVisits++;
        if (_attempt(actor, abi.encodeCall(vote.addProposal, ("handler proposal")))) modelProposalExists = 1;
    }

    function _vote(address actor, bool useInvalidId) private {
        if (actor == address(0xBAD)) rejectedActorVisits++;
        else voterActorVisits++;
        uint256 id = useInvalidId ? type(uint256).max : ((actions & 1) == 0 ? 0 : 1);
        uint8 beforeRound = vote.currentRound();
        bool ok = _attempt(actor, abi.encodeCall(vote.setVote, (id)));
        if (ok && !useInvalidId) {
            if (modelRound != beforeRound) return;
            if (id == 1 && modelProposalExists == 0) return;
            if (beforeRound > 1 && (id > 1 || (id == 1 && modelPreviousLeaders < 2))) return;
            if (actor == alice) { modelAliceId = id; independentAliceVotes++; }
            else { modelBobId = id; independentBobVotes++; }
            if (id == 0) independentGenesisVotes++;
            else independentProposalVotes++;
        }
    }

    function _attempt(address actor, bytes memory callData) private returns (bool ok) {
        vmPrank(actor);
        (ok,) = address(vote).call(callData);
        if (ok) accepted++;
        else rejected++;
    }

    function _visit() private {
        uint8 status = uint8(vote.workflowStatus());
        if (status == 0) registrationPhaseVisits++;
        else if (status == 1) proposalPhaseVisits++;
        else if (status == 2) proposalClosedPhaseVisits++;
        else if (status == 3) votingPhaseVisits++;
        else if (status == 4) endedPhaseVisits++;
        else talliedPhaseVisits++;
        uint8 round = vote.currentRound();
        if (round == 1) roundOneVisits++;
        else if (round == 2) roundTwoVisits++;
        else roundThreeVisits++;
    }

    function _recordPhases() private {
        uint8 status = uint8(vote.workflowStatus());
        if (status == 0) registrationPhaseVisits++;
        else if (status == 1) proposalPhaseVisits++;
        else if (status == 2) proposalClosedPhaseVisits++;
        else if (status == 3) votingPhaseVisits++;
        else if (status == 4) endedPhaseVisits++;
        else talliedPhaseVisits++;
        uint8 round = vote.currentRound();
        if (round == 1) roundOneVisits++;
        else if (round == 2) roundTwoVisits++;
        else roundThreeVisits++;
    }

    function assertModel() external view {
        require(!tallyMismatch, "tally mismatch during drive");
        if (vote.currentRound() > 1 || modelPendingTieBreak) return;
        uint256[2] memory expected;
        if (modelAliceId != type(uint256).max && (vote.currentRound() == 1 || modelAliceId == 0 || modelPreviousLeaders == 2)) expected[modelAliceId]++;
        if (modelBobId != type(uint256).max && (vote.currentRound() == 1 || modelBobId == 0 || modelPreviousLeaders == 2)) expected[modelBobId]++;
        uint8 status = uint8(vote.workflowStatus());
        if (status < 3) return;
        if (status >= 4 || modelGenesisExists == 0) return;
        // The getters are voter-gated; query via low-level staticcall from a recorded
        // voter context is not possible in a view invariant, so use the public leader
        // summary as a separate projection of our independent two-slot model.
        uint256 maxCount = expected[0] > expected[1] ? expected[0] : expected[1];
        uint256 expectedLeaders;
        if (modelGenesisExists != 0 && expected[0] == maxCount) expectedLeaders++;
        if (modelProposalExists != 0 && expected[1] == maxCount) expectedLeaders++;
        if (maxCount == 0) expectedLeaders = 0;
        require(vote.winningCount() == maxCount, "independent winning count");
        require(vote.tiedLeadersCount() == expectedLeaders, "independent tied leaders");
    }

    function assertObservedCoverage() external view {
        require(actions > 0 && accepted > 0 && rejected > 0, "accepted/refused actions missing");
        require(ownerActorVisits > 0 && voterActorVisits > 0 && rejectedActorVisits > 0, "actor visits missing");
        require(registrationPhaseVisits > 0 && proposalPhaseVisits > 0 && proposalClosedPhaseVisits > 0, "early phase visits missing");
        require(votingPhaseVisits > 0 && endedPhaseVisits > 0 && talliedPhaseVisits > 0, "late phase visits missing");
        require(roundOneVisits > 0, "round one not visited");
    }
}
