import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { createVote, WorkflowStatus } from "./helpers.js";

describe("Voting registration", async function () {
  const { viem } = await network.create();
  const accounts = await viem.getWalletClients();
  const alice = accounts[1];
  const bob = accounts[2];
  const mallory = accounts[3];

  it("enforces owner priority, status arguments, voter registration and state preservation", async function () {
    const { voting } = await createVote(viem);
    await viem.assertions.revertWithCustomError(
      voting.write.addVoter([alice.account.address], { account: mallory.account }),
      voting, "NotTheOwner",
    );
    await viem.assertions.emitWithArgs(
      voting.write.addVoter([alice.account.address]), voting, "VoterRegistered", [alice.account.address],
    );
    assert.deepEqual(await voting.read.getVoter([alice.account.address], { account: alice.account }), {
      isRegistered: true, hasVoted: false, proposalsCount: 0, votedProposalId: 0n,
    });

    await voting.write.startProposalsRegistering();
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.addVoter([bob.account.address]), voting, "WrongWorkflowStatus",
      [WorkflowStatus.RegisteringVoters, WorkflowStatus.ProposalsRegistrationStarted],
    );
    assert.deepEqual(await voting.read.getVoter([bob.account.address], { account: alice.account }), {
      isRegistered: false, hasVoted: false, proposalsCount: 0, votedProposalId: 0n,
    });
    // Both the caller and phase are invalid: the owner check has priority.
    await viem.assertions.revertWithCustomError(
      voting.write.addVoter([bob.account.address], { account: mallory.account }),
      voting, "NotTheOwner",
    );
  });

  it("rejects a second owner addVoter without changing voter or workflow state", async function () {
    const { voting } = await createVote(viem);
    await voting.write.addVoter([alice.account.address]);

    const beforeVoter = await voting.read.getVoter([alice.account.address], { account: alice.account });
    const beforeStatus = await voting.read.workflowStatus();
    const beforeRound = await voting.read.currentRound();
    const beforeLeader = await voting.read.winningProposalID();
    const beforeLeaderCount = await voting.read.winningCount();
    const beforeTies = await voting.read.tiedLeadersCount();

    await viem.assertions.revertWithCustomError(
      voting.write.addVoter([alice.account.address]),
      voting,
      "VoterAlreadyRegistered",
    );

    assert.deepEqual(
      await voting.read.getVoter([alice.account.address], { account: alice.account }),
      beforeVoter,
    );
    assert.equal(await voting.read.workflowStatus(), beforeStatus);
    assert.equal(await voting.read.currentRound(), beforeRound);
    assert.equal(await voting.read.winningProposalID(), beforeLeader);
    assert.equal(await voting.read.winningCount(), beforeLeaderCount);
    assert.equal(await voting.read.tiedLeadersCount(), beforeTies);
  });

  it("permits open requests once, caps UTF-8 bytes, and never grants voter rights", async function () {
    const { voting } = await createVote(viem);
    const exact = "é".repeat(70); // 140 UTF-8 bytes
    await viem.assertions.emitWithArgs(
      voting.write.requestRegistration([exact], { account: alice.account }),
      voting, "RegistrationRequested", [alice.account.address, exact],
    );
    await viem.assertions.revertWithCustomError(
      voting.write.requestRegistration([""], { account: alice.account }), voting, "AlreadyRequested",
    );
    await viem.assertions.revertWithCustomError(
      voting.read.getVoter([alice.account.address], { account: alice.account }), voting, "NotAVoter",
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.requestRegistration(["a".repeat(141)], { account: bob.account }),
      voting, "RequestMessageTooLong", [],
    );
    await viem.assertions.emitWithArgs(
      voting.write.requestRegistration(["a".repeat(140)], { account: bob.account }),
      voting, "RegistrationRequested", [bob.account.address, "a".repeat(140)],
    );
    await voting.write.addVoter([alice.account.address]);
    await viem.assertions.revertWithCustomError(
      voting.write.requestRegistration([""], { account: alice.account }), voting, "VoterAlreadyRegistered",
    );
    await voting.write.startProposalsRegistering();
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.requestRegistration(["x".repeat(141)], { account: mallory.account }),
      voting, "WrongWorkflowStatus",
      [WorkflowStatus.RegisteringVoters, WorkflowStatus.ProposalsRegistrationStarted],
    );
  });
});
