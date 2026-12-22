import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { createVote, readEventLogsOf, WorkflowStatus } from "./helpers.js";

describe("Voting tie-break rounds", async function () {
  const { viem } = await network.create();
  const accounts = await viem.getWalletClients();
  const voters = accounts.slice(1, 5);

  it("reopens a tie, clears live counters, excludes eliminated proposals and accepts revotes", async function () {
    const { voting, publicClient, owner } = await createVote(viem);
    for (const voter of voters) await voting.write.addVoter([voter.account.address]);
    await voting.write.startProposalsRegistering();
    await voting.write.addProposal(["North"], { account: voters[0].account });
    await voting.write.addProposal(["South"], { account: voters[1].account });
    await voting.write.endProposalsRegistering();
    await voting.write.startVotingSession();

    for (const [voter, proposalId] of [[voters[0], 1n], [voters[1], 2n], [voters[2], 1n], [voters[3], 2n]] as const) {
      await voting.write.setVote([proposalId], { account: voter.account });
    }
    assert.equal(await voting.read.winningCount(), 2n);
    assert.equal(await voting.read.tiedLeadersCount(), 2n);

    await voting.write.endVotingSession();
    const tallyHash = await voting.write.tallyVotes({ account: owner });
    const tieEvents = await readEventLogsOf({ publicClient, abi: voting.abi, hash: tallyHash, eventName: "TieBreakStarted" });
    assert.equal(tieEvents.length, 1);
    assert.equal((tieEvents[0] as { args: { round: number } }).args.round, 2);
    const statusEvents = await readEventLogsOf({ publicClient, abi: voting.abi, hash: tallyHash, eventName: "WorkflowStatusChange" });
    assert.equal(statusEvents.length, 1);
    assert.deepEqual((statusEvents[0] as { args: object }).args, { previousStatus: WorkflowStatus.VotingSessionEnded, newStatus: WorkflowStatus.VotingSessionStarted });
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.VotingSessionStarted);
    assert.equal(await voting.read.currentRound(), 2);
    assert.equal(await voting.read.previousWinningCount(), 2n);
    assert.equal(await voting.read.winningProposalID(), 0n);
    assert.equal(await voting.read.winningCount(), 0n);
    assert.equal(await voting.read.tiedLeadersCount(), 0n);
    for (let id = 0; id < 3; id++) {
      assert.equal(((await voting.read.getOneProposal([BigInt(id)], { account: voters[0].account })) as { voteCount: bigint }).voteCount, 0n);
    }
    assert.equal(((await voting.read.getVoter([voters[0].account.address], { account: voters[0].account })) as { hasVoted: boolean }).hasVoted, false);

    await viem.assertions.revertWithCustomError(
      voting.write.setVote([0n], { account: voters[0].account }), voting, "NotATiedProposal",
    );
    assert.equal(((await voting.read.getVoter([voters[0].account.address], { account: voters[0].account })) as { hasVoted: boolean }).hasVoted, false);

    for (const [voter, proposalId] of [[voters[0], 1n], [voters[1], 1n], [voters[2], 2n]] as const) {
      await voting.write.setVote([proposalId], { account: voter.account });
    }
    assert.deepEqual(
      await Promise.all([0n, 1n, 2n].map(async (id) => ((await voting.read.getOneProposal([id], { account: voters[0].account })) as { voteCount: bigint }).voteCount)),
      [0n, 2n, 1n],
    );
    assert.equal(await voting.read.winningProposalID(), 1n);
    assert.equal(await voting.read.winningCount(), 2n);
    assert.equal(await voting.read.tiedLeadersCount(), 1n);
    for (const voter of voters.slice(0, 3)) {
      assert.equal(((await voting.read.getVoter([voter.account.address], { account: voter.account })) as { hasVoted: boolean }).hasVoted, true);
    }
  });

  it("finalizes a tie-break round with no ballots", async function () {
    const { voting, publicClient, owner } = await createVote(viem);
    for (const voter of voters.slice(0, 2)) await voting.write.addVoter([voter.account.address]);
    await voting.write.startProposalsRegistering();
    await voting.write.addProposal(["North"], { account: voters[0].account });
    await voting.write.addProposal(["South"], { account: voters[1].account });
    await voting.write.endProposalsRegistering();
    await voting.write.startVotingSession();
    await voting.write.setVote([1n], { account: voters[0].account });
    await voting.write.setVote([2n], { account: voters[1].account });
    await voting.write.endVotingSession();
    await voting.write.tallyVotes({ account: owner });

    await voting.write.endVotingSession({ account: owner });
    const tallyHash = await voting.write.tallyVotes({ account: owner });
    const statusEvents = await readEventLogsOf({ publicClient, abi: voting.abi, hash: tallyHash, eventName: "WorkflowStatusChange" });
    assert.equal(statusEvents.length, 1);
    assert.deepEqual((statusEvents[0] as { args: object }).args, { previousStatus: WorkflowStatus.VotingSessionEnded, newStatus: WorkflowStatus.VotesTallied });
    assert.equal(await voting.read.currentRound(), 2);
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.VotesTallied);
    assert.equal(await voting.read.winningProposalID(), 0n);
    assert.equal(await voting.read.winningCount(), 0n);
    assert.equal(await voting.read.tiedLeadersCount(), 0n);
    assert.equal(((await voting.read.getOneProposal([1n], { account: voters[0].account })) as { voteCount: bigint }).voteCount, 0n);
    assert.equal(((await voting.read.getOneProposal([2n], { account: voters[0].account })) as { voteCount: bigint }).voteCount, 0n);
  });

  it("hands a third-round tie to the owner and resolves only a tied leader once", async function () {
    const { voting, publicClient, owner } = await createVote(viem);
    const [outsider] = voters;
    for (const voter of voters) await voting.write.addVoter([voter.account.address]);
    await voting.write.startProposalsRegistering();
    await voting.write.addProposal(["North"], { account: voters[0].account });
    await voting.write.addProposal(["South"], { account: voters[1].account });
    await voting.write.endProposalsRegistering();
    await voting.write.startVotingSession();

    // Two votes per proposal yield a tie after each round.
    for (let round = 1; round <= 2; round++) {
      for (const [voter, id] of [[voters[0], 1n], [voters[1], 2n], [voters[2], 1n], [voters[3], 2n]] as const) {
        await voting.write.setVote([id], { account: voter.account });
      }
      await voting.write.endVotingSession({ account: owner });
      const hash = await voting.write.tallyVotes({ account: owner });
      const started = await readEventLogsOf({ publicClient, abi: voting.abi, hash, eventName: "TieBreakStarted" });
      assert.equal((started[0] as { args: { round: number } }).args.round, round + 1);
    }

    // In round three all four eligible voters again split 2–2.
    for (const [voter, id] of [[voters[0], 1n], [voters[1], 2n], [voters[2], 1n], [voters[3], 2n]] as const) {
      await voting.write.setVote([id], { account: voter.account });
    }
    await voting.write.endVotingSession({ account: owner });
    const hash = await voting.write.tallyVotes({ account: owner });
    assert.equal(await voting.read.currentRound(), 3);
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.VotingSessionEnded);
    assert.equal(await voting.read.awaitingOwnerTieBreak(), true);
    assert.equal(await voting.read.winningCount(), 2n);
    assert.equal(await voting.read.tiedLeadersCount(), 2n);
    assert.equal((await readEventLogsOf({ publicClient, abi: voting.abi, hash, eventName: "TieAwaitingOwnerResolution" })).length, 1);
    assert.equal((await readEventLogsOf({ publicClient, abi: voting.abi, hash, eventName: "TieBreakStarted" })).length, 0);

    await viem.assertions.revertWithCustomError(voting.write.tallyVotes({ account: owner }), voting, "TieBreakPendingOwnerResolution");
    await viem.assertions.revertWithCustomError(voting.write.resolveTie([0n], { account: outsider.account }), voting, "NotTheOwner");
    await viem.assertions.revertWithCustomError(voting.write.resolveTie([0n], { account: owner }), voting, "NotATiedProposal");
    await viem.assertions.revertWithCustomError(voting.write.resolveTie([99n], { account: owner }), voting, "ProposalNotFound");
    assert.equal(await voting.read.awaitingOwnerTieBreak(), true);

    const resolveHash = await voting.write.resolveTie([2n], { account: owner });
    assert.equal((await readEventLogsOf({ publicClient, abi: voting.abi, hash: resolveHash, eventName: "TieResolvedByOwner" }) as unknown as { args: { proposalId: bigint } }[])[0].args.proposalId, 2n);
    const changed = await readEventLogsOf({ publicClient, abi: voting.abi, hash: resolveHash, eventName: "WorkflowStatusChange" });
    assert.deepEqual((changed[0] as { args: object }).args, { previousStatus: WorkflowStatus.VotingSessionEnded, newStatus: WorkflowStatus.VotesTallied });
    assert.equal(await voting.read.winningProposalID(), 2n);
    assert.equal(await voting.read.awaitingOwnerTieBreak(), false);
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.VotesTallied);
    await viem.assertions.revertWithCustomError(voting.write.resolveTie([1n], { account: owner }), voting, "NoTieToResolve");
    await viem.assertions.revertWithCustomError(voting.write.tallyVotes({ account: owner }), voting, "WrongWorkflowStatus");
  });
});
