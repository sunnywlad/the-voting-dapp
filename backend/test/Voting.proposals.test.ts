import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { createVote, expectPanic, readEventLogsOf, WorkflowStatus } from "./helpers.js";

describe("Voting proposals", async function () {
  const { viem } = await network.create();
  const accounts = await viem.getWalletClients();
  const alice = accounts[1];
  const bob = accounts[2];
  const stranger = accounts[3];

  it("seeds silent GENESIS at index zero and preserves state on rejected proposals", async function () {
    const { voting, publicClient } = await createVote(viem);
    await voting.write.addVoter([alice.account.address]);
    const startHash = await voting.write.startProposalsRegistering();
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.ProposalsRegistrationStarted);
    assert.deepEqual(await voting.read.getOneProposal([0n], { account: alice.account }), { description: "GENESIS", voteCount: 0n });
    await viem.assertions.revertWithCustomError(
      voting.write.addProposal([""], { account: alice.account }), voting, "EmptyProposal",
    );
    assert.deepEqual(await voting.read.getVoter([alice.account.address], { account: alice.account }), {
      isRegistered: true, hasVoted: false, proposalsCount: 0, votedProposalId: 0n,
    });
    await expectPanic(() => voting.read.getOneProposal([1n], { account: alice.account }), 0x32n, "unknown proposal getter");
    const genesis = await voting.read.getOneProposal([0n], { account: alice.account });
    assert.equal(genesis.description, "GENESIS");

    // The start transaction emits only WorkflowStatusChange, never ProposalRegistered.
    const genesisLogs = await readEventLogsOf({ publicClient, abi: voting.abi, hash: startHash, eventName: "ProposalRegistered" });
    assert.equal(genesisLogs.length, 0);
  });

  it("uses a per-voter cap, allows aggregate growth, and emits indexed ids and arguments", async function () {
    const { voting, publicClient } = await createVote(viem);
    await voting.write.addVoter([alice.account.address]);
    await voting.write.addVoter([bob.account.address]);
    await voting.write.startProposalsRegistering();
    for (const [sender, descriptions, startId] of [
      [alice, ["A1", "A2", "A3"], 1],
      [bob, ["B1", "B2", "B3"], 4],
    ] as const) {
      for (let i = 0; i < descriptions.length; i++) {
        const description = descriptions[i];
        const hash = await voting.write.addProposal([description], { account: sender.account });
        const logs = await readEventLogsOf({ publicClient, abi: voting.abi, hash, eventName: "ProposalRegistered" });
        assert.equal(logs.length, 1);
        assert.equal(logs[0].args.proposalId, BigInt(startId + i));
        assert.equal(logs[0].args.proposer.toLowerCase(), sender.account.address.toLowerCase());
        assert.equal(logs[0].args.description, description);
        assert.deepEqual(await voting.read.getOneProposal([BigInt(startId + i)], { account: alice.account }), { description, voteCount: 0n });
      }
    }
    await viem.assertions.revertWithCustomError(
      voting.write.addProposal(["A4"], { account: alice.account }), voting, "MaxProposalsPerVoterReached",
    );
    assert.deepEqual(await voting.read.getVoter([alice.account.address], { account: alice.account }), {
      isRegistered: true, hasVoted: false, proposalsCount: 3, votedProposalId: 0n,
    });
    assert.deepEqual(await voting.read.getVoter([bob.account.address], { account: alice.account }), {
      isRegistered: true, hasVoted: false, proposalsCount: 3, votedProposalId: 0n,
    });
    await viem.assertions.revertWithCustomErrorWithArgs(
      voting.write.addProposal([""], { account: stranger.account }), voting, "NotAVoter", [],
    );
  });

  it("accepts whitespace and duplicate descriptions, including from the registered owner", async function () {
    const { voting, publicClient } = await createVote(viem);
    const ownerAddress = await voting.read.owner();
    await voting.write.addVoter([ownerAddress]);
    await voting.write.addVoter([alice.account.address]);
    await voting.write.startProposalsRegistering();

    for (const [sender, description, id] of [
      [ownerAddress, "   ", 1n],
      [alice.account.address, "repeat", 2n],
      [alice.account.address, "repeat", 3n],
    ] as const) {
      const hash = await voting.write.addProposal([description], { account: sender });
      const logs = await readEventLogsOf({ publicClient, abi: voting.abi, hash, eventName: "ProposalRegistered" });
      assert.equal(logs.length, 1);
      assert.equal(logs[0].args.proposalId, id);
      assert.equal(logs[0].args.proposer.toLowerCase(), sender.toLowerCase());
      assert.equal(logs[0].args.description, description);
      assert.deepEqual(await voting.read.getOneProposal([id], { account: alice.account }), { description, voteCount: 0n });
    }
    assert.deepEqual(await voting.read.getVoter([ownerAddress], { account: alice.account }), {
      isRegistered: true, hasVoted: false, proposalsCount: 1, votedProposalId: 0n,
    });
    assert.deepEqual(await voting.read.getVoter([alice.account.address], { account: alice.account }), {
      isRegistered: true, hasVoted: false, proposalsCount: 2, votedProposalId: 0n,
    });
  });
});
