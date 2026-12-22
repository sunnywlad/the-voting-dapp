import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { network } from "hardhat";
import {
  advanceTo,
  createVote,
  deployRawClone,
  expectPanic,
  PANIC_CODES,
  readEventLogsOf,
  registerVoters,
  WorkflowStatus,
} from "./helpers.js";

describe("qualification des helpers", async () => {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();

  it("crée un clone de factory, inscrit, avance et trace le vote", async () => {
    const { voting, factory, address, owner } = await createVote(viem, { subject: "qualification" });
    assert.equal(await factory.read.isFromFactory([address]), true);
    assert.equal((await voting.read.owner()).toLowerCase(), owner.toLowerCase());
    assert.equal(await voting.read.currentRound(), 1);

    await registerVoters(voting, owner);
    await advanceTo(voting, WorkflowStatus.ProposalsRegistrationStarted);
    assert.equal((await voting.read.getVoter([owner])).isRegistered, true);
    await voting.write.addProposal(["A"], { account: (await viem.getWalletClients())[0].account });
    await advanceTo(voting, WorkflowStatus.VotingSessionStarted);
    const [voter] = await viem.getWalletClients();
    const voteHash = await voting.write.setVote([1n], { account: voter.account });
    const voteEvents = await readEventLogsOf({
      publicClient,
      abi: voting.abi,
      hash: voteHash,
      eventName: "Voted",
    });
    assert.equal(voteEvents.length, 1);
    assert.equal(voteEvents[0].args.voter.toLowerCase(), owner.toLowerCase());
    assert.equal(voteEvents[0].args.proposalId, 1n);
    assert.equal(await voting.read.workflowStatus(), WorkflowStatus.VotingSessionStarted);
  });

  it("initialise un clone brut et décode un panic hors limites", async () => {
    const { factory, owner } = await createVote(viem);
    const raw = await deployRawClone(viem, await factory.read.implementation());
    assert.equal(await factory.read.isFromFactory([raw.address]), false);
    assert.equal(await raw.voting.read.currentRound(), 0);
    await raw.voting.write.initialize([owner]);
    await registerVoters(raw.voting, owner);
    await expectPanic(() => raw.voting.read.getOneProposal([1n]), PANIC_CODES.ArrayOutOfBounds, "hors limites");
  });
});
