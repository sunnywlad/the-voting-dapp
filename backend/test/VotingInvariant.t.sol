// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;
import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {VotingFactory} from "../contracts/VotingFactory.sol";
import {Voting} from "../contracts/voting.sol";

import {VotingHandler} from "./handlers/VotingHandler.sol";

contract VotingInvariantTest is StdInvariant, Test {
    VotingHandler handler;
    function setUp() public {
        handler = new VotingHandler();
        targetContract(address(handler));
        bytes4[] memory selectors = new bytes4[](1);
        selectors[0] = VotingHandler.step.selector;
        targetSelector(FuzzSelector(address(handler), selectors));
    }
    /// forge-config: default.invariant.runs = 64
    /// forge-config: default.invariant.depth = 24
    function invariant_ownerRoundAndIndependentCounts() public view {
        require(handler.vote().owner() == address(handler));
        require(handler.vote().currentRound() <= 3 && handler.vote().currentRound() >= 1);
        handler.assertModel();
    }
    function afterInvariant() public view {
        require(handler.actions() > 0, "handler never called");
        handler.assertObservedCoverage();
    }
}

