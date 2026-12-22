import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { advanceTo, createVote, readEventLogsOf, WorkflowStatus } from "./helpers.js";

describe("Voting valid votes and counters", async function () {
  const { viem } = await network.create();
  const accounts = await viem.getWalletClients();
  const voters = accounts.slice(1, 5);

  it("counts GENESIS and valid votes, updating voter, proposal, leader and ties after every ballot", async function () {
    const { voting, publicClient } = await createVote(viem);
    for (const voter of voters) await voting.write.addVoter([voter.account.address]);
    await voting.write.startProposalsRegistering();
    await voting.write.addProposal(["North"], { account: voters[0].account });
    await voting.write.addProposal(["South"], { account: voters[1].account });
    await voting.write.endProposalsRegistering();
    await voting.write.startVotingSession();

    const descriptions = ["GENESIS", "North", "South"];
    const counts = [0n, 0n, 0n];
    let leader = 0n;
    let winningCount = 0n;
    let tiedLeadersCount = 0n;
    const ballots = [
      [voters[0], 0n],
      [voters[1], 1n],
      [voters[2], 1n],
      [voters[3], 2n],
    ] as const;

    for (const [voter, proposalId] of ballots) {
      const hash = await voting.write.setVote([proposalId], { account: voter.account });
      counts[Number(proposalId)]++;
      const count = counts[Number(proposalId)];
      if (count > winningCount) {
        leader = proposalId;
        winningCount = count;
        tiedLeadersCount = 1n;
      } else if (count === winningCount) {
        tiedLeadersCount++;
      }

      const events = await readEventLogsOf({ publicClient, abi: voting.abi, hash, eventName: "Voted" });
      assert.equal(events.length, 1);
      assert.equal(events[0].args.voter.toLowerCase(), voter.account.address.toLowerCase());
      assert.equal(events[0].args.proposalId, proposalId);

      assert.equal(await voting.read.winningProposalID(), leader);
      assert.equal(await voting.read.winningCount(), winningCount);
      assert.equal(await voting.read.tiedLeadersCount(), tiedLeadersCount);
      for (let id = 0; id < counts.length; id++) {
        assert.deepEqual(await voting.read.getOneProposal([BigInt(id)], { account: voter.account }), {
          description: descriptions[id], voteCount: counts[id],
        });
      }
      assert.deepEqual(await voting.read.getVoter([voter.account.address], { account: voter.account }), {
        isRegistered: true,
        hasVoted: true,
        proposalsCount: voter === voters[0] || voter === voters[1] ? 1 : 0,
        votedProposalId: proposalId,
      });
    }
  });

  it("rejects unauthorized, out-of-phase, repeated, missing and ineligible votes without state changes", async function () {
    const { voting } = await createVote(viem);
    const [owner, alice, bob, stranger] = accounts;
    await voting.write.addVoter([alice.account.address]);
    await voting.write.addVoter([bob.account.address]);
    await voting.write.startProposalsRegistering({ account: owner.account });
    await voting.write.addProposal(["first"], { account: alice.account });
    await voting.write.addProposal(["eliminated"], { account: alice.account });

    const snapshot = async () => ({
      status: await voting.read.workflowStatus(),
      round: await voting.read.currentRound(),
      winner: await voting.read.winningProposalID(),
      winningCount: await voting.read.winningCount(),
      tied: await voting.read.tiedLeadersCount(),
      alice: await voting.read.getVoter([alice.account.address], { account: alice.account }),
      bob: await voting.read.getVoter([bob.account.address], { account: alice.account }),
      genesis: await voting.read.getOneProposal([0n], { account: alice.account }),
      proposal1: await voting.read.getOneProposal([1n], { account: alice.account }),
      proposal2: await voting.read.getOneProposal([2n], { account: alice.account }),
    });
    const unchanged = async (call: () => Promise<unknown>) => {
      const before = await snapshot();
      await call();
      assert.deepEqual(await snapshot(), before);
    };

    await unchanged(() => viem.assertions.revertWithCustomError(
      voting.write.setVote([0n], { account: stranger.account }), voting, "NotAVoter",
    ));
    await unchanged(() => viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.setVote([0n], { account: alice.account }), voting, "WrongWorkflowStatus",
      [WorkflowStatus.VotingSessionStarted, WorkflowStatus.ProposalsRegistrationStarted],
    ));
    await voting.write.endProposalsRegistering({ account: owner.account });
    await voting.write.startVotingSession({ account: owner.account });

    // id 0 (GENESIS) and the last existing id (1) are both valid boundaries.
    await voting.write.setVote([0n], { account: alice.account });
    await unchanged(() => viem.assertions.revertWithCustomError(
      voting.write.setVote([1n], { account: alice.account }), voting, "VoterAlreadyVoted",
    ));
    // Double-vote guard precedes both bounds and tie eligibility.
    await unchanged(() => viem.assertions.revertWithCustomError(
      voting.write.setVote([2n ** 256n - 1n], { account: alice.account }), voting, "VoterAlreadyVoted",
    ));
    await unchanged(() => viem.assertions.revertWithCustomError(
      voting.write.setVote([2n ** 256n - 1n], { account: bob.account }), voting, "ProposalNotFound",
    ));
    await voting.write.setVote([1n], { account: bob.account });
    assert.equal(await voting.read.winningCount(), 1n);
    assert.equal(await voting.read.tiedLeadersCount(), 2n);

    await voting.write.endVotingSession({ account: owner.account });
    await unchanged(() => viem.assertions.revertWithCustomError(
      voting.write.setVote([1n], { account: alice.account }), voting, "WrongWorkflowStatus",
    ));
    await voting.write.tallyVotes({ account: owner.account });
    assert.equal(await voting.read.currentRound(), 2);
    // A tie reopened round two; a different eligible voter can now vote again.
    await voting.write.setVote([0n], { account: alice.account });
    const beforeIneligible = await snapshot();
    await viem.assertions.revertWithCustomError(
      voting.write.setVote([2n], { account: bob.account }), voting, "NotATiedProposal",
    );
    assert.deepEqual(await snapshot(), beforeIneligible);
  });

  it("prioritizes workflow status over vote-specific validation and accepts the last valid id", async function () {
    const { voting } = await createVote(viem);
    const [owner, alice] = accounts;
    await voting.write.addVoter([alice.account.address]);
    await voting.write.startProposalsRegistering({ account: owner.account });
    const snapshot = async () => ({
      status: await voting.read.workflowStatus(),
      voter: await voting.read.getVoter([alice.account.address], { account: alice.account }),
      leader: await voting.read.winningProposalID(),
      count: await voting.read.winningCount(),
      genesis: await voting.read.getOneProposal([0n], { account: alice.account }),
    });
    const before = await snapshot();
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.setVote([2n ** 256n - 1n], { account: alice.account }), voting, "WrongWorkflowStatus",
      [WorkflowStatus.VotingSessionStarted, WorkflowStatus.ProposalsRegistrationStarted],
    );
    assert.deepEqual(await snapshot(), before);
    await voting.write.addProposal(["last"], { account: alice.account });
    await advanceTo(voting, WorkflowStatus.VotingSessionStarted, { account: owner.account });
    await voting.write.setVote([1n], { account: alice.account });
    assert.deepEqual(await voting.read.getOneProposal([1n], { account: alice.account }), {
      description: "last", voteCount: 1n,
    });
  });
});
