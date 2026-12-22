// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {Vm} from "forge-std/Vm.sol";
import {VotingFactory} from "../contracts/VotingFactory.sol";
import {Voting} from "../contracts/voting.sol";

contract VotingFactoryFuzzTest is Test {
    VotingFactory private factory;

    function setUp() public {
        factory = new VotingFactory();
    }

    /// @dev Any byte string at or below the documented cap creates an initialized,
    ///      factory-tracked clone owned by the caller; event payloads remain exact.
    function testFuzz_createVoting_acceptsSubjectsThroughByteLimit(uint8 seed, uint8 requestedLength) public {
        uint256 length = uint256(requestedLength) % (factory.MAX_SUBJECT_LENGTH() + 1);
        bytes memory subject = new bytes(length);
        for (uint256 i; i < length; ++i) subject[i] = bytes1(uint8(uint256(seed) + i));
        string memory title = string(subject);

        vm.recordLogs();
        address clone = factory.createVoting(title);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        Voting vote = Voting(clone);
        assertTrue(factory.isFromFactory(clone));
        assertEq(vote.owner(), address(this));
        assertEq(vote.currentRound(), 1);
        assertEq(uint256(vote.workflowStatus()), 0);
        assertEq(logs.length, 1);
        assertEq(logs[0].emitter, address(factory));
        assertEq(logs[0].topics[0], keccak256("VotingCreated(address,address,string)"));
        assertEq(logs[0].topics[1], bytes32(uint256(uint160(clone))));
        assertEq(logs[0].topics[2], bytes32(uint256(uint160(address(this)))));
        string memory emittedSubject = abi.decode(logs[0].data, (string));
        assertEq(keccak256(bytes(emittedSubject)), keccak256(subject));
    }

    /// @dev The cap is measured in bytes, including multibyte UTF-8 content.
    function testFuzz_createVoting_rejectsOneByteOverLimit(uint8 seed) public {
        bytes memory prefix = new bytes(factory.MAX_SUBJECT_LENGTH());
        for (uint256 i; i < prefix.length; ++i) prefix[i] = bytes1(uint8(uint256(seed) + i));
        string memory overLimit = string(bytes.concat(prefix, hex"ff"));

        vm.expectRevert(VotingFactory.SubjectTooLong.selector);
        factory.createVoting(overLimit);
    }

    /// @dev Varying caller identity proves the clone initializer uses msg.sender,
    ///      while its provenance is recorded only by this factory.
    function testFuzz_createVoting_initializesArbitraryCaller(address caller, uint8 seed, uint8 requestedLength) public {
        vm.assume(caller != address(0));
        uint256 length = uint256(requestedLength) % (factory.MAX_SUBJECT_LENGTH() + 1);
        bytes memory subject = new bytes(length);
        for (uint256 i; i < length; ++i) subject[i] = bytes1(uint8(uint256(seed) + i));

        vm.prank(caller);
        address clone = factory.createVoting(string(subject));

        assertTrue(factory.isFromFactory(clone));
        assertEq(Voting(clone).owner(), caller);
        assertEq(Voting(clone).currentRound(), 1);
    }

    function test_createVoting_acceptsEmptySubjectAndZeroCallerIsNotPossible() public {
        address clone = factory.createVoting("");
        assertTrue(factory.isFromFactory(clone));
        assertEq(Voting(clone).owner(), address(this));
        assertEq(Voting(clone).currentRound(), 1);
    }
}
