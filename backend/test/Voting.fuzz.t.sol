// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Voting} from "../contracts/voting.sol";

contract VotingFuzzTest is Test {
    Voting private voting;
    address private constant OWNER = address(0xA11CE);
    address private constant VOTER = address(0xB0B);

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
        voting = Voting(clone);
        voting.initialize(OWNER);
    }

    function testFuzz_addVoter_acceptsArbitraryNonzeroAddress(address voter) public {
        vm.assume(voter != address(0));
        vm.prank(OWNER);
        voting.addVoter(voter);
        vm.prank(voter);
        Voting.VoterView memory state = voting.getVoter(voter);
        assertTrue(state.isRegistered);
        assertFalse(state.hasVoted);
        assertEq(state.proposalsCount, 0);
        assertEq(state.votedProposalId, 0);
    }

    function testFuzz_addVoter_duplicateRevertsWithoutMutation(address voter) public {
        vm.assume(voter != address(0));
        vm.prank(OWNER);
        voting.addVoter(voter);
        vm.prank(OWNER);
        vm.expectRevert(Voting.VoterAlreadyRegistered.selector);
        voting.addVoter(voter);
        assertEq(uint256(voting.workflowStatus()), 0);
        vm.prank(voter);
        assertTrue(voting.getVoter(voter).isRegistered);
    }

    function testFuzz_requestRegistration_acceptsMessagesThroughByteLimit(uint8 seed, uint8 requestedLength) public {
        uint256 length = uint256(requestedLength) % (voting.MAX_REQUEST_MESSAGE_LENGTH() + 1);
        bytes memory message = _bytes(seed, length);
        address requester = address(uint160(uint256(keccak256(abi.encode(seed, requestedLength)))));
        vm.assume(requester != address(0));
        vm.prank(requester);
        voting.requestRegistration(string(message));
        vm.prank(OWNER);
        voting.addVoter(requester);
        vm.prank(requester);
        assertTrue(voting.getVoter(requester).isRegistered);
    }

    function testFuzz_requestRegistration_rejectsOneByteOverLimit(uint8 seed) public {
        bytes memory message = _bytes(seed, voting.MAX_REQUEST_MESSAGE_LENGTH() + 1);
        vm.expectRevert(Voting.RequestMessageTooLong.selector);
        voting.requestRegistration(string(message));
        assertEq(uint256(voting.workflowStatus()), 0);
        vm.prank(OWNER);
        voting.addVoter(VOTER); // failure did not reserve registration request state
    }

    function testFuzz_addProposal_acceptsNonemptyDescriptions(uint8 seed, uint8 requestedLength) public {
        uint256 length = 1 + uint256(requestedLength) % 140;
        bytes memory description = _bytes(seed, length);
        _startProposals();
        vm.prank(VOTER);
        voting.addProposal(string(description));
        vm.prank(VOTER);
        Voting.ProposalView memory proposal = voting.getOneProposal(1);
        assertEq(keccak256(bytes(proposal.description)), keccak256(description));
        vm.prank(VOTER);
        assertEq(voting.getVoter(VOTER).proposalsCount, 1);
    }

    function testFuzz_addProposal_rejectsEmptyDescriptionWithoutMutation(uint8 count) public {
        _startProposals();
        uint8 bounded = count % 4;
        for (uint8 i; i < bounded; ++i) {
            vm.prank(VOTER);
            voting.addProposal("existing");
        }
        vm.prank(VOTER);
        vm.expectRevert(Voting.EmptyProposal.selector);
        voting.addProposal("");
        vm.prank(VOTER);
        assertEq(voting.getVoter(VOTER).proposalsCount, bounded);
        vm.prank(VOTER);
        assertEq(keccak256(bytes(voting.getOneProposal(uint256(bounded)).description)), keccak256(bytes(bounded == 0 ? "GENESIS" : "existing")));
    }

    function testFuzz_addProposal_enforcesPerVoterQuotaAndPreservesExistingProposals(uint8 seed) public {
        _startProposals();
        for (uint8 i; i < voting.MAX_PROPOSALS_PER_VOTER(); ++i) {
            vm.prank(VOTER);
            voting.addProposal(string(abi.encodePacked("p", bytes1(uint8(uint256(seed) + i)))));
        }
        uint256 lastId = voting.MAX_PROPOSALS_PER_VOTER();
        vm.prank(VOTER);
        vm.expectRevert(Voting.MaxProposalsPerVoterReached.selector);
        voting.addProposal("over quota");
        vm.prank(VOTER);
        assertEq(voting.getVoter(VOTER).proposalsCount, voting.MAX_PROPOSALS_PER_VOTER());
        vm.prank(VOTER);
        assertEq(keccak256(bytes(voting.getOneProposal(lastId).description)), keccak256(abi.encodePacked("p", bytes1(uint8(uint256(seed) + 2)))));
    }

    function testFuzz_quotaIsPerVoterAndAggregateCanGrow(uint8 seed) public {
        address second = address(uint160(uint256(keccak256(abi.encode(seed)))));
        vm.assume(second != address(0) && second != OWNER && second != VOTER);
        vm.prank(OWNER);
        voting.addVoter(second);
        _startProposals();
        for (uint8 i; i < voting.MAX_PROPOSALS_PER_VOTER(); ++i) {
            vm.prank(VOTER);
            voting.addProposal("first voter");
        }
        vm.prank(second);
        voting.addProposal("second voter proposal");
        vm.prank(second);
        assertEq(voting.getVoter(second).proposalsCount, 1);
        vm.prank(second);
        assertEq(keccak256(bytes(voting.getOneProposal(4).description)), keccak256("second voter proposal"));
    }

    function testFuzz_setVote_validAndInvalidIds(address voter, uint8 requestedId) public {
        vm.assume(voter != address(0) && voter != OWNER);
        vm.prank(OWNER);
        voting.addVoter(voter);
        vm.prank(OWNER);
        voting.startProposalsRegistering(); // one valid proposal id: GENESIS (0)
        vm.prank(OWNER);
        voting.endProposalsRegistering();
        vm.prank(OWNER);
        voting.startVotingSession();

        uint256 id = uint256(requestedId) % 2;
        vm.prank(voter);
        if (id == 1) {
            vm.expectRevert(Voting.ProposalNotFound.selector);
            voting.setVote(id);
        } else {
            voting.setVote(id);
            assertEq(voting.winningProposalID(), id);
            assertEq(voting.winningCount(), 1);
            assertEq(voting.tiedLeadersCount(), 1);
            vm.prank(voter);
            assertEq(voting.getOneProposal(id).voteCount, 1);
        }
    }

    function testFuzz_voteDistributionMatchesIndependentCounts(uint8 seed, uint8 requestedBallots) public {
        address[4] memory voters = [address(0xB01), address(0xB02), address(0xB03), address(0xB04)];
        uint256 ballotCount = uint256(requestedBallots) % (voters.length + 1);
        uint256[3] memory expected;

        for (uint256 i; i < voters.length; ++i) {
            vm.prank(OWNER);
            voting.addVoter(voters[i]);
        }
        vm.prank(OWNER);
        voting.startProposalsRegistering();
        vm.prank(voters[0]); voting.addProposal("A");
        vm.prank(voters[1]); voting.addProposal("B");
        vm.prank(OWNER);
        voting.endProposalsRegistering();
        vm.prank(OWNER);
        voting.startVotingSession();

        // Independent model: derive each ballot from seed and index, then count in memory.
        for (uint256 i; i < ballotCount; ++i) {
            uint256 id = uint256(keccak256(abi.encode(seed, i))) % 3;
            expected[id]++;
            vm.prank(voters[i % voters.length]);
            voting.setVote(id);
        }

        uint256 maxCount;
        uint256 leaders;
        bool anyBallot = ballotCount != 0;
        for (uint256 id; id < expected.length; ++id) {
            vm.prank(voters[0]);
            assertEq(voting.getOneProposal(id).voteCount, expected[id]);
            if (expected[id] > maxCount) maxCount = expected[id];
        }
        if (anyBallot) {
            for (uint256 id; id < expected.length; ++id) {
                if (expected[id] == maxCount) leaders++;
            }
        }
        assertEq(voting.winningCount(), maxCount);
        assertEq(voting.tiedLeadersCount(), leaders);
        assertTrue(expected[voting.winningProposalID()] == maxCount);
        for (uint256 id; id < expected.length; ++id) {
            vm.prank(voters[0]);
            bool expectedLeader = anyBallot && expected[id] == maxCount;
            assertEq((voting.getOneProposal(id).voteCount == maxCount) && anyBallot, expectedLeader);
        }
    }

    function testFuzz_votePermutationPreservesFinalDistribution(uint8 seed, uint8 requestedBallots) public {
        uint256 ballotCount = uint256(requestedBallots) % 5;
        uint256[3] memory expected;
        uint256[4] memory ballots;
        address[4] memory voters = [address(0xB01), address(0xB02), address(0xB03), address(0xB04)];

        Voting forward = voting;
        Voting reverse = _newVotingClone();
        _prepareVote(forward, voters);
        _prepareVote(reverse, voters);

        for (uint256 i; i < ballotCount; ++i) {
            ballots[i] = uint256(keccak256(abi.encode(seed, i))) % 3;
            expected[ballots[i]]++;
        }

        for (uint256 i; i < ballotCount; ++i) {
            vm.prank(voters[i]);
            forward.setVote(ballots[i]);
            vm.prank(voters[ballotCount - 1 - i]);
            reverse.setVote(ballots[ballotCount - 1 - i]);
        }

        uint256 maxCount;
        uint256 leaders;
        for (uint256 id; id < expected.length; ++id) {
            vm.prank(voters[0]);
            assertEq(forward.getOneProposal(id).voteCount, expected[id]);
            vm.prank(voters[0]);
            assertEq(reverse.getOneProposal(id).voteCount, expected[id]);
            if (expected[id] > maxCount) maxCount = expected[id];
        }
        if (ballotCount != 0) {
            for (uint256 id; id < expected.length; ++id) {
                if (expected[id] == maxCount) leaders++;
            }
        }

        assertEq(forward.winningCount(), maxCount);
        assertEq(reverse.winningCount(), maxCount);
        assertEq(forward.tiedLeadersCount(), leaders);
        assertEq(reverse.tiedLeadersCount(), leaders);
        for (uint256 id; id < expected.length; ++id) {
            bool isLeader = ballotCount != 0 && expected[id] == maxCount;
            vm.prank(voters[0]);
            assertEq((forward.getOneProposal(id).voteCount == maxCount) && ballotCount != 0, isLeader);
            vm.prank(voters[0]);
            assertEq((reverse.getOneProposal(id).voteCount == maxCount) && ballotCount != 0, isLeader);
        }
        // The provisional winningProposalID is intentionally not compared: ties may
        // retain whichever co-leader first reached the top in each ordering.
    }

    function _prepareVote(Voting target, address[4] memory voters) private {
        for (uint256 i; i < voters.length; ++i) {
            vm.prank(OWNER);
            target.addVoter(voters[i]);
        }
        vm.prank(OWNER);
        target.startProposalsRegistering();
        vm.prank(voters[0]); target.addProposal("A");
        vm.prank(voters[1]); target.addProposal("B");
        vm.prank(OWNER);
        target.endProposalsRegistering();
        vm.prank(OWNER);
        target.startVotingSession();
    }

    function _newVotingClone() private returns (Voting clone) {
        Voting implementation = new Voting();
        bytes memory code = abi.encodePacked(
            hex"3d602d80600a3d3981f3363d3d373d3d3d363d73",
            address(implementation),
            hex"5af43d82803e903d91602b57fd5bf3"
        );
        address cloneAddress;
        assembly ("memory-safe") { cloneAddress := create(0, add(code, 0x20), mload(code)) }
        require(cloneAddress != address(0), "clone deployment failed");
        clone = Voting(cloneAddress);
        clone.initialize(OWNER);
    }

    function _startProposals() private {
        vm.prank(OWNER);
        voting.addVoter(VOTER);
        vm.prank(OWNER);
        voting.startProposalsRegistering();
    }

    function _bytes(uint8 seed, uint256 length) private pure returns (bytes memory data) {
        data = new bytes(length);
        for (uint256 i; i < length; ++i) data[i] = bytes1(uint8(uint256(seed) + i));
    }
}
