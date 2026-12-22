// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;
import {VotingFactory} from "../contracts/VotingFactory.sol";
import {Voting} from "../contracts/voting.sol";

contract VotingQualificationTest {
    function testFactoryClone() public {
        VotingFactory factory = new VotingFactory();
        address clone = factory.createVoting("qualification");
        Voting vote = Voting(clone);
        require(factory.isFromFactory(clone) && vote.owner() == address(this));
        require(vote.currentRound() == 1 && uint(vote.workflowStatus()) == 0);
        vote.addVoter(address(this));
        require(vote.getVoter(address(this)).isRegistered);
    }
    function testFuzzFactoryClone(uint8 value) public {
        Voting vote = Voting(new VotingFactory().createVoting(""));
        vote.addVoter(address(this));
        require(vote.owner() == address(this) && vote.currentRound() == 1);
        if (value % 2 == 0) vote.startProposalsRegistering();
        require(vote.owner() == address(this) && vote.currentRound() == 1);
    }
}

