import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { createVote, readEventLogsOf, WorkflowStatus } from "./helpers.js";

describe("Voting phases and access priorities", async function () {
  const { viem } = await network.create();
  const accounts = await viem.getWalletClients();
  const owner = accounts[0];
  const voter = accounts[1];
  const stranger = accounts[2];

  it("enforces onlyOwner before status and onlyVoters before status", async function () {
    const { voting } = await createVote(viem);
    await viem.assertions.revertWithCustomError(
      voting.write.endProposalsRegistering({ account: stranger.account }), voting, "NotTheOwner",
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.endProposalsRegistering(), voting, "WrongWorkflowStatus",
      [WorkflowStatus.ProposalsRegistrationStarted, WorkflowStatus.RegisteringVoters],
    );
    await viem.assertions.revertWithCustomError(
      voting.write.addProposal(["unauthorized"], { account: stranger.account }), voting, "NotAVoter",
    );
    await viem.assertions.revertWithCustomError(
      voting.read.getVoter([stranger.account.address], { account: stranger.account }), voting, "NotAVoter",
    );
    await viem.assertions.revertWithCustomError(
      voting.read.getOneProposal([0n], { account: stranger.account }), voting, "NotAVoter",
    );
    // These calls also violate their phase. The voter guard must win first.
    await viem.assertions.revertWithCustomError(
      voting.write.setVote([0n], { account: stranger.account }), voting, "NotAVoter",
    );
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.RegisteringVoters);
    await voting.write.addVoter([voter.account.address]);
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.setVote([0n], { account: voter.account }), voting, "WrongWorkflowStatus",
      [WorkflowStatus.VotingSessionStarted, WorkflowStatus.RegisteringVoters],
    );
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.addProposal(["wrong phase"], { account: voter.account }), voting, "WrongWorkflowStatus",
      [WorkflowStatus.ProposalsRegistrationStarted, WorkflowStatus.RegisteringVoters],
    );
    assert.deepEqual(await voting.read.getVoter([voter.account.address], { account: voter.account }), {
      isRegistered: true, hasVoted: false, proposalsCount: 0, votedProposalId: 0n,
    });
  });

  it("reports the required and current phase for every owner transition and preserves status", async function () {
    const { voting } = await createVote(viem);
    const transitions = [
      ["startProposalsRegistering", WorkflowStatus.RegisteringVoters],
      ["startVotingSession", WorkflowStatus.ProposalsRegistrationEnded],
      ["endVotingSession", WorkflowStatus.VotingSessionStarted],
      ["tallyVotes", WorkflowStatus.VotingSessionEnded],
    ] as const;

    for (const [method, expected] of transitions) {
      if (expected === WorkflowStatus.RegisteringVoters) continue;
      await viem.assertions.revertWithCustomErrorWithArgs(
        voting.write[method](), voting, "WrongWorkflowStatus",
        [expected, WorkflowStatus.RegisteringVoters],
      );
      assert.equal(await voting.read.workflowStatus(), WorkflowStatus.RegisteringVoters);
    }

    await voting.write.startProposalsRegistering();
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.startProposalsRegistering(), voting, "WrongWorkflowStatus",
      [WorkflowStatus.RegisteringVoters, WorkflowStatus.ProposalsRegistrationStarted],
    );
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.ProposalsRegistrationStarted);

    await viem.assertions.revertWithCustomError(
      voting.write.startProposalsRegistering({ account: stranger.account }), voting, "NotTheOwner",
    );
    const lateTransitions = [
      ["startProposalsRegistering", WorkflowStatus.RegisteringVoters, WorkflowStatus.ProposalsRegistrationStarted],
      ["startVotingSession", WorkflowStatus.ProposalsRegistrationEnded, WorkflowStatus.ProposalsRegistrationStarted],
      ["endVotingSession", WorkflowStatus.VotingSessionStarted, WorkflowStatus.ProposalsRegistrationStarted],
      ["tallyVotes", WorkflowStatus.VotingSessionEnded, WorkflowStatus.ProposalsRegistrationStarted],
    ] as const;
    for (const [method, expected, current] of lateTransitions) {
      await viem.assertions.revertWithCustomError(
        voting.write[method]({ account: stranger.account }), voting, "NotTheOwner",
      );
      await viem.assertions.revertWithCustomErrorWithArgs(
        voting.write[method](), voting, "WrongWorkflowStatus",
        [expected, current],
      );
      assert.equal(await voting.read.workflowStatus(), current);
    }
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.ProposalsRegistrationStarted);
  });

  it("checks role and phase guards throughout the complete workflow without mutating state", async function () {
    const { voting } = await createVote(viem);
    await voting.write.addVoter([voter.account.address]);
    const transitions = [
      ["startProposalsRegistering", WorkflowStatus.RegisteringVoters],
      ["endProposalsRegistering", WorkflowStatus.ProposalsRegistrationStarted],
      ["startVotingSession", WorkflowStatus.ProposalsRegistrationEnded],
      ["endVotingSession", WorkflowStatus.VotingSessionStarted],
      ["tallyVotes", WorkflowStatus.VotingSessionEnded],
    ] as const;
    for (let phase = 0; phase <= WorkflowStatus.VotesTallied; phase++) {
      const snapshot = async () => ({
        phase: await voting.read.workflowStatus(),
        voter: await voting.read.getVoter([voter.account.address], { account: voter.account }),
        stranger: await voting.read.getVoter([stranger.account.address], { account: voter.account }),
        genesis: phase > 0 ? await voting.read.getOneProposal([0n], { account: voter.account }) : null,
        winning: await voting.read.winningCount(),
        round: await voting.read.currentRound(),
      });
      const unchanged = async (call: () => Promise<void>) => {
        const before = await snapshot();
        await call();
        assert.deepEqual(await snapshot(), before);
      };
      for (const [method, expected] of transitions) {
        for (const account of [voter.account, stranger.account]) {
          await unchanged(() => viem.assertions.revertWithCustomError(
            voting.write[method]({ account }), voting, "NotTheOwner",
          ));
        }
        if (phase !== expected) {
          await unchanged(() => viem.assertions.revertWithCustomErrorWithArgs(
            voting.write[method]({ account: owner.account }), voting, "WrongWorkflowStatus", [expected, phase],
          ));
        }
      }
      for (const account of [voter.account, stranger.account]) {
        await unchanged(() => viem.assertions.revertWithCustomError(
          voting.write.addVoter([stranger.account.address], { account }), voting, "NotTheOwner",
        ));
      }
      if (phase !== WorkflowStatus.RegisteringVoters) {
        await unchanged(() => viem.assertions.revertWithCustomErrorWithArgs(
          voting.write.addVoter([stranger.account.address]), voting, "WrongWorkflowStatus", [WorkflowStatus.RegisteringVoters, phase],
        ));
        for (const account of [owner.account, voter.account, stranger.account]) {
          await unchanged(() => viem.assertions.revertWithCustomErrorWithArgs(
            voting.write.requestRegistration(["request"], { account }), voting, "WrongWorkflowStatus", [WorkflowStatus.RegisteringVoters, phase],
          ));
        }
      }
      for (const account of [owner.account, stranger.account]) {
        await unchanged(() => viem.assertions.revertWithCustomError(
          voting.write.addProposal([""], { account }), voting, "NotAVoter",
        ));
        await unchanged(() => viem.assertions.revertWithCustomError(
          voting.write.setVote([999n], { account }), voting, "NotAVoter",
        ));
        await unchanged(() => viem.assertions.revertWithCustomError(
          voting.read.getVoter([voter.account.address], { account }), voting, "NotAVoter",
        ));
        await unchanged(() => viem.assertions.revertWithCustomError(
          voting.read.getOneProposal([0n], { account }), voting, "NotAVoter",
        ));
      }
      if (phase !== WorkflowStatus.ProposalsRegistrationStarted) {
        await unchanged(() => viem.assertions.revertWithCustomErrorWithArgs(
          voting.write.addProposal([""], { account: voter.account }), voting, "WrongWorkflowStatus", [WorkflowStatus.ProposalsRegistrationStarted, phase],
        ));
      }
      if (phase !== WorkflowStatus.VotingSessionStarted) {
        await unchanged(() => viem.assertions.revertWithCustomErrorWithArgs(
          voting.write.setVote([999n], { account: voter.account }), voting, "WrongWorkflowStatus", [WorkflowStatus.VotingSessionStarted, phase],
        ));
      }
      if (phase < transitions.length) await voting.write[transitions[phase][0]]();
    }
  });

  it("emits exact phase transitions with the enum values", async function () {
    const { voting } = await createVote(viem);
    const transitions = [
      ["startProposalsRegistering", WorkflowStatus.RegisteringVoters, WorkflowStatus.ProposalsRegistrationStarted],
      ["endProposalsRegistering", WorkflowStatus.ProposalsRegistrationStarted, WorkflowStatus.ProposalsRegistrationEnded],
      ["startVotingSession", WorkflowStatus.ProposalsRegistrationEnded, WorkflowStatus.VotingSessionStarted],
      ["endVotingSession", WorkflowStatus.VotingSessionStarted, WorkflowStatus.VotingSessionEnded],
    ] as const;
    for (const [method, previous, next] of transitions) {
      const hash = await voting.write[method]({ account: owner.account });
      const logs = await readEventLogsOf({ publicClient: await viem.getPublicClient(), abi: voting.abi, hash, eventName: "WorkflowStatusChange" });
      assert.equal(logs.length, 1);
      assert.deepEqual(logs[0].args, { previousStatus: previous, newStatus: next });
      assert.equal(await voting.read.workflowStatus(), next);
    }
    const hash = await voting.write.tallyVotes({ account: owner.account });
    const logs = await readEventLogsOf({ publicClient: await viem.getPublicClient(), abi: voting.abi, hash, eventName: "WorkflowStatusChange" });
    assert.deepEqual(logs[0].args, { previousStatus: WorkflowStatus.VotingSessionEnded, newStatus: WorkflowStatus.VotesTallied });
  });
});
