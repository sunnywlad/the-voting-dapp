// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Voting} from "../contracts/voting.sol";

/// @notice Scenario invariants checked against counters kept only in test memory.
contract VotingModelInvariantTest is Test {
    address private constant OWNER = address(0xA110);
    address[4] private voters = [address(0xB01), address(0xB02), address(0xB03), address(0xB04)];
    Voting private vote;

    function setUp() public {
        Voting implementation = new Voting();
        bytes memory code = abi.encodePacked(
            hex"3d602d80600a3d3981f3363d3d373d3d3d363d73",
            address(implementation),
            hex"5af43d82803e903d91602b57fd5bf3"
        );
        address clone;
        assembly ("memory-safe") { clone := create(0, add(code, 0x20), mload(code)) }
        require(clone != address(0), "clone deployment failed");
        vote = Voting(clone);
        vote.initialize(OWNER);
        for (uint256 i; i < voters.length; ++i) {
            vm.prank(OWNER);
            vote.addVoter(voters[i]);
        }
    }

    function testFuzz_rightsPhasesAndPerRoundCounts(uint8 seed) public {
        // Rights and phase boundaries: failed calls cannot advance state or change the model.
        vm.expectRevert(Voting.NotTheOwner.selector);
        vote.startProposalsRegistering();
        vm.prank(OWNER);
        vote.startProposalsRegistering();
        assertEq(uint256(vote.workflowStatus()), 1);
        vm.prank(voters[0]);
        vote.addProposal("A");
        vm.prank(OWNER);
        vm.expectRevert(Voting.NotAVoter.selector);
        vote.addProposal("unauthorized");
        vm.prank(voters[0]);
        vote.addProposal("B");
        vm.prank(OWNER);
        vote.endProposalsRegistering();
        vm.prank(OWNER);
        vote.startVotingSession();
        vm.prank(voters[0]);
        vm.expectRevert(Voting.ProposalNotFound.selector);
        vote.setVote(3);

        uint256[3] memory expected;
        for (uint256 i; i < voters.length; ++i) {
            uint256 id = uint256(keccak256(abi.encode(seed, i))) % 3;
            expected[id]++;
            vm.prank(voters[i]);
            vote.setVote(id);
            vm.prank(voters[i]);
            vm.expectRevert(Voting.VoterAlreadyVoted.selector);
            vote.setVote(id);
        }
        _assertRoundModel(expected, 3);

        vm.prank(OWNER);
        vote.endVotingSession();
        assertEq(uint256(vote.workflowStatus()), 4);
        vm.prank(voters[0]);
        vm.expectRevert(abi.encodeWithSelector(
            Voting.WrongWorkflowStatus.selector,
            Voting.WorkflowStatus.VotingSessionStarted,
            Voting.WorkflowStatus.VotingSessionEnded
        ));
        vote.setVote(0);
    }

    function test_tieBreakEligibilityAndRoundIsolation() public {
        _openVotingWithTwoProposals();
        uint256[3] memory roundOne;
        uint256[4] memory ballots = [uint256(0), 1, 0, 1];
        for (uint256 i; i < ballots.length; ++i) {
            roundOne[ballots[i]]++;
            vm.prank(voters[i]);
            vote.setVote(ballots[i]);
        }
        _assertRoundModel(roundOne, 2);
        vm.prank(OWNER);
        vote.endVotingSession();
        vm.prank(OWNER);
        vote.tallyVotes();
        assertEq(vote.currentRound(), 2);
        assertEq(vote.previousWinningCount(), 2);
        assertEq(vote.winningCount(), 0);
        assertEq(vote.tiedLeadersCount(), 0);
        assertEq(uint256(vote.workflowStatus()), 3);

        // Round 2 accepts only IDs tied at the independent round-one maximum.
        vm.prank(voters[0]);
        vote.setVote(0);
        vm.prank(voters[1]);
        vote.setVote(1);
        vm.prank(voters[2]);
        vm.expectRevert(Voting.NotATiedProposal.selector);
        vote.setVote(2); // GENESIS was not a round-one leader.
        uint256[3] memory roundTwo = [uint256(1), 1, 0];
        _assertRoundModel(roundTwo, 2);
        vm.prank(OWNER);
        vote.endVotingSession();
        vm.prank(OWNER);
        vote.tallyVotes();
        assertEq(vote.currentRound(), 3);
        assertEq(vote.previousWinningCount(), 1);
        assertEq(uint256(vote.workflowStatus()), uint256(Voting.WorkflowStatus.VotingSessionStarted));

        // Since only IDs 0 and 1 tied in round 2, the third round keeps that eligibility.
        vm.prank(voters[0]);
        vote.setVote(0);
        vm.prank(voters[1]);
        vote.setVote(1);
        vm.prank(voters[2]);
        vm.expectRevert(Voting.NotATiedProposal.selector);
        vote.setVote(2);
        uint256[3] memory roundThree = [uint256(1), 1, 0];
        _assertRoundModel(roundThree, 2);
    }

    function _openVotingWithTwoProposals() private {
        vm.prank(OWNER); vote.startProposalsRegistering();
        vm.prank(voters[0]); vote.addProposal("A");
        vm.prank(voters[1]); vote.addProposal("B");
        vm.prank(OWNER); vote.endProposalsRegistering();
        vm.prank(OWNER); vote.startVotingSession();
    }

    function _assertRoundModel(uint256[3] memory expected, uint256 proposalCount) private {
        uint256 maxCount;
        for (uint256 i; i < proposalCount; ++i) if (expected[i] > maxCount) maxCount = expected[i];
        uint256 leaders;
        if (maxCount != 0) {
            for (uint256 i; i < proposalCount; ++i) if (expected[i] == maxCount) leaders++;
        }
        for (uint256 i; i < proposalCount; ++i) {
            vm.prank(voters[0]);
            assertEq(vote.getOneProposal(i).voteCount, expected[i]);
        }
        assertEq(vote.winningCount(), maxCount);
        assertEq(vote.tiedLeadersCount(), leaders);
        if (maxCount != 0) assertEq(expected[vote.winningProposalID()], maxCount);
    }
}
