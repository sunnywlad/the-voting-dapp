import { network } from "hardhat";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { createVote, deployRawClone, readEventLogsOf } from "./helpers.js";

describe("VotingFactory", async function () {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [owner, requester] = await viem.getWalletClients();

  it("creates and initializes a clone atomically, and records its provenance", async function () {
    const subject = "Vote title";
    const { factory, voting, address } = await createVote(viem, { subject, owner: owner.account.address });
    assert.equal((await voting.read.owner()).toLowerCase(), owner.account.address.toLowerCase());
    assert.equal(await voting.read.currentRound(), 1);
    assert.equal(await factory.read.isFromFactory([address]), true);

    const implementationAddress = await factory.read.implementation();
    const implementation = await viem.getContractAt("Voting", implementationAddress);
    assert.equal((await implementation.read.owner()).toLowerCase(), "0x000000000000000000000000000000000000dead");
    assert.equal(await implementation.read.currentRound(), 0);
    assert.equal(await factory.read.isFromFactory([implementationAddress]), false);
    await viem.assertions.revertWithCustomError(
      implementation.write.initialize([owner.account.address]), implementation, "AlreadyInitialized",
    );

    const rawClone = await deployRawClone(viem, implementationAddress);
    assert.equal(await factory.read.isFromFactory([rawClone.address]), false);
    assert.equal((await rawClone.voting.read.owner()).toLowerCase(), "0x0000000000000000000000000000000000000000");
    assert.equal(await rawClone.voting.read.currentRound(), 0);

    const hash = await factory.write.createVoting([subject], { account: owner.account });
    const events = await readEventLogsOf({ publicClient, abi: factory.abi, hash, eventName: "VotingCreated" });
    assert.equal(events.length, 1);
    assert.equal(events[0].args.subject, subject);
  });

  it("accepts a 140-byte UTF-8 subject and rejects 141 bytes", async function () {
    const factory = await viem.deployContract("VotingFactory");
    const accepted = "é".repeat(70);
    const rejected = `${accepted}a`;
    assert.equal(new TextEncoder().encode(accepted).length, 140);
    assert.equal(new TextEncoder().encode(rejected).length, 141);
    await viem.assertions.emit(factory.write.createVoting([accepted]), factory, "VotingCreated");
    await viem.assertions.revertWithCustomError(factory.write.createVoting([rejected]), factory, "SubjectTooLong");
  });

  it("limits registration messages by UTF-8 byte length", async function () {
    const { voting } = await createVote(viem, { owner: owner.account.address });
    const accepted = "é".repeat(70);
    const rejected = `${accepted}a`;
    assert.equal(new TextEncoder().encode(accepted).length, 140);
    assert.equal(new TextEncoder().encode(rejected).length, 141);
    await viem.assertions.emit(voting.write.requestRegistration([accepted], { account: requester.account }), voting, "RegistrationRequested");

    const anotherVote = await createVote(viem, { owner: owner.account.address });
    await viem.assertions.revertWithCustomError(
      anotherVote.voting.write.requestRegistration([rejected], { account: requester.account }),
      anotherVote.voting,
      "RequestMessageTooLong",
    );
  });

  it("keeps the state of two factory clones independent", async function () {
    const first = await createVote(viem, { owner: owner.account.address });
    const second = await createVote(viem, { owner: owner.account.address });
    await first.voting.write.startProposalsRegistering();
    assert.equal(await first.voting.read.workflowStatus(), 1);
    assert.equal(await second.voting.read.workflowStatus(), 0);
    assert.equal(await second.voting.read.currentRound(), 1);
  });
});
