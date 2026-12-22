// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {Voting} from "../contracts/voting.sol";

contract VotingInitializeTest is Test {
    Voting private implementation;
    Voting private clone;

    function setUp() public {
        implementation = new Voting();
        clone = Voting(Clones.clone(address(implementation)));
    }

    function testInitializeSetsOwnerAndStartsRoundOne() public {
        address expectedOwner = address(0xBEEF);
        clone.initialize(expectedOwner);
        assertEq(clone.owner(), expectedOwner);
        assertEq(clone.currentRound(), 1);
    }

    function testInitializeCannotBeCalledTwice() public {
        clone.initialize(address(0xBEEF));
        vm.expectRevert(Voting.AlreadyInitialized.selector);
        clone.initialize(address(0xCAFE));
    }

    function testInitializeRejectsZeroOwner() public {
        vm.expectRevert(Voting.InvalidOwner.selector);
        clone.initialize(address(0));
    }

    function testImplementationCannotBeInitialized() public {
        assertEq(implementation.owner(), address(0xdead));
        assertEq(implementation.currentRound(), 0);
        vm.expectRevert(Voting.AlreadyInitialized.selector);
        implementation.initialize(address(this));
    }
}
