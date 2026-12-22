/**
 * Shared helpers for the Voting integration test suite.
 *
 * Rules of this module:
 * - It holds NO network connection. Each test file creates its own connection
 *   (`const connection = await network.create()`) and passes the clients and
 *   the contracts to the helpers below, so the helpers stay pure functions of
 *   their arguments.
 * - A Voting instance is only usable as a CLONE. The implementation deployed
 *   by VotingFactory has a dead owner (0x...dEaD) and currentRound 0, so
 *   every workflow helper below runs against a clone: either created by the
 *   factory (initialized) or a raw EIP-1167 clone (not initialized).
 * - The workflow helpers are RESUMABLE: they read the current status of the
 *   vote before every step, so they can be called on a vote already advanced
 *   by a previous helper, and they can be called again with another target.
 */

import { strict as assert } from "node:assert";

import { ContractFunctionRevertedError, parseEventLogs } from "viem";
import type {
  Abi,
  Account,
  Address,
  ContractEventName,
  GetContractReturnType,
  Hash,
  Hex,
  ParseEventLogsReturnType,
} from "viem";

import type {
  HardhatViemHelpers,
  PublicClient,
  WalletClient,
} from "@nomicfoundation/hardhat-viem/types";

import type { Voting$Type } from "../artifacts/contracts/voting.sol/artifacts.js";
import type { VotingFactory$Type } from "../artifacts/contracts/VotingFactory.sol/artifacts.js";

export type VotingAbi = Voting$Type["abi"];
export type VotingFactoryAbi = VotingFactory$Type["abi"];

/**
 * Client pair the contract instances are bound to. Same shape as the one the
 * Hardhat viem helpers use internally, so the instances they return are
 * assignable to the instance types below.
 */
export type ContractClient = {
  public: PublicClient;
  wallet: WalletClient;
};

/** A Voting clone, as returned by the factory or by a raw clone deployment. */
export type VotingInstance = GetContractReturnType<VotingAbi, ContractClient, Address>;

/** The VotingFactory, which deploys and initializes the Voting clones. */
export type VotingFactoryInstance = GetContractReturnType<
  VotingFactoryAbi,
  ContractClient,
  Address
>;

/**
 * The steps of the voting process, in the exact order of the
 * `Voting.WorkflowStatus` enum of the contract. The numeric values are part
 * of the contract ABI (the frontend hardcodes them), so they must not be
 * renumbered.
 */
export enum WorkflowStatus {
  RegisteringVoters = 0,
  ProposalsRegistrationStarted = 1,
  ProposalsRegistrationEnded = 2,
  VotingSessionStarted = 3,
  VotingSessionEnded = 4,
  VotesTallied = 5,
}

/**
 * Owner call that moves the workflow from the status of the same index to the
 * next one. Index 4 (VotingSessionEnded) is `tallyVotes`, which either
 * finalizes the vote (VotesTallied) or reopens it (VotingSessionStarted) when
 * a tie-break round is needed: see `advanceTo`.
 */
export const ADVANCE_STEPS = [
  "startProposalsRegistering",
  "endProposalsRegistering",
  "startVotingSession",
  "endVotingSession",
  "tallyVotes",
] as const;

export type AdvanceStep = (typeof ADVANCE_STEPS)[number];

/**
 * Solidity panic codes, as bigint, ready to be compared with the first
 * argument of a Panic revert.
 */
export const PANIC_CODES = {
  /** 0x32: array out of bounds. */
  ArrayOutOfBounds: 50n,
  /** 0x11: arithmetic overflow or underflow. */
  ArithmeticOverflow: 0x11n,
} as const;

/**
 * EIP-1167 minimal proxy bytecode, split in two halves around the
 * implementation address: 0x3d602d80600a3d3981f3363d3d373d3d3d363d73
 * <implementation> 5af43d82803e903d91602b57fd5bf3.
 */
const CLONE_PREFIX = "0x3d602d80600a3d3981f3363d3d373d3d3d363d73";
const CLONE_SUFFIX = "5af43d82803e903d91602b57fd5bf3";

export interface AdvanceOptions {
  /**
   * Account sending the owner calls. Defaults to the account of the wallet
   * client the contract instance is bound to.
   */
  account?: Account;
  /**
   * Public client used to wait for the receipts of the owner calls. Optional:
   * Hardhat mines synchronously, so the next read already sees the new state.
   */
  publicClient?: PublicClient;
}

export interface CreateVoteOptions {
  /**
   * Subject of the vote, carried by the VotingCreated event. Never stored on
   * chain. Defaults to an empty string.
   */
  subject?: string;
  /**
   * Address that will own the vote: the msg.sender of `createVoting`.
   * Defaults to the first wallet client of the connection.
   */
  owner?: Address;
}

export interface CreatedVote {
  factory: VotingFactoryInstance;
  voting: VotingInstance;
  address: Address;
  owner: Address;
  publicClient: PublicClient;
  walletClient: WalletClient;
}

export interface RawClone {
  address: Address;
  voting: VotingInstance;
  publicClient: PublicClient;
  walletClient: WalletClient;
}

/**
 * Deploys the VotingFactory and creates one vote through it: a Voting clone
 * deployed AND initialized in the same transaction, owned by the caller of
 * `createVoting`.
 *
 * The clone address is read from the VotingCreated event: `createVoting`
 * performs an internal CREATE, so the receipt of the transaction has no
 * contract address.
 */
export async function createVote(
  viem: HardhatViemHelpers,
  options: CreateVoteOptions = {},
): Promise<CreatedVote> {
  const publicClient = await viem.getPublicClient();
  const walletClient = await resolveWalletClient(viem, options.owner);
  const client: ContractClient = { public: publicClient, wallet: walletClient };

  const factory = await viem.deployContract("VotingFactory", [], { client });

  const subject = options.subject ?? "";
  const hash = await factory.write.createVoting([subject], {
    account: walletClient.account,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  // Filtering on the event name is the typed equivalent of looking for the
  // VotingCreated log among the logs of the receipt.
  const logs = parseEventLogs({
    abi: factory.abi,
    logs: receipt.logs,
    eventName: "VotingCreated",
  });
  const created = logs[0];
  assert.ok(created, "no VotingCreated event found in the createVoting receipt");
  const address = created.args.voting;

  const voting = await viem.getContractAt("Voting", address, { client });

  return {
    factory,
    voting,
    address,
    owner: walletClient.account.address,
    publicClient,
    walletClient,
  };
}

/**
 * Deploys a raw EIP-1167 clone of the Voting implementation, WITHOUT calling
 * `initialize`: the clone starts with owner = address(0) and currentRound = 0.
 * Used to test the `initialize` function and its AlreadyInitialized guard.
 */
export async function deployRawClone(
  viem: HardhatViemHelpers,
  implementation: Address,
  options: { owner?: Address } = {},
): Promise<RawClone> {
  const publicClient = await viem.getPublicClient();
  const walletClient = await resolveWalletClient(viem, options.owner);
  const client: ContractClient = { public: publicClient, wallet: walletClient };

  const bytecode = `${CLONE_PREFIX}${implementation.toLowerCase().slice(2)}${CLONE_SUFFIX}` as Hex;
  const hash = await walletClient.deployContract({
    abi: [],
    bytecode,
    account: walletClient.account,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  const address = receipt.contractAddress;
  assert.ok(address, "the raw clone deployment returned no contract address");

  const voting = await viem.getContractAt("Voting", address, { client });

  return { address, voting, publicClient, walletClient };
}

/**
 * Advances the workflow of a vote until it reaches `target`.
 *
 * The current status is read before every step, so the helper is resumable
 * and can be called on a vote already advanced by a previous call. When the
 * current status already equals the target, nothing is done. When it is past
 * the target, an error is thrown: the workflow only moves forward.
 *
 * `tallyVotes` does not always move forward: on a tie it reopens the vote in
 * VotingSessionStarted (tie-break round). The helper follows the path BEFORE
 * the target instead of assuming a fixed sequence of steps.
 */
export async function advanceTo(
  voting: VotingInstance,
  target: WorkflowStatus,
  options: AdvanceOptions = {},
): Promise<void> {
  let current = Number(await voting.read.workflowStatus());

  while (current !== target) {
    if (current > target) {
      throw new Error(
        `advanceTo: the workflow is already at status ${current}, past the target ${target}: the workflow only moves forward.`,
      );
    }

    const step: AdvanceStep | undefined = ADVANCE_STEPS[current];
    if (step === undefined) {
      throw new Error(`advanceTo: no advance step known for status ${current}`);
    }

    const hash = await callAdvanceStep(voting, step, options);
    if (options.publicClient !== undefined) {
      await options.publicClient.waitForTransactionReceipt({ hash });
    }

    const next = Number(await voting.read.workflowStatus());
    if (next === current) {
      throw new Error(
        `advanceTo: ${step} left the workflow at status ${current}: the vote is waiting for the owner to resolve a tie (awaitingOwnerTieBreak).`,
      );
    }
    current = next;
  }
}

/**
 * Registers voters in the whitelist, in the given order. The caller must be
 * the owner of the vote and the workflow must be at RegisteringVoters.
 */
export async function registerVoters(
  voting: VotingInstance,
  ...addresses: readonly Address[]
): Promise<void> {
  for (const address of addresses) {
    await voting.write.addVoter([address]);
  }
}

/**
 * Asserts that a call reverts with a Solidity Panic carrying `expectedCode`.
 *
 * viem exposes no `revertWithPanic` assertion, so the revert is checked by
 * hand: the `cause` chain is walked up to the ContractFunctionRevertedError,
 * whose decoded data must be a Panic with the expected code. The error
 * MESSAGE is never inspected: it is unreliable, and a hexadecimal address may
 * contain the same characters as a panic code.
 */
export async function expectPanic(
  fn: () => Promise<unknown>,
  expectedCode: bigint,
  message: string,
): Promise<void> {
  let caught: unknown;
  let reverted = false;
  try {
    await fn();
  } catch (error) {
    caught = error;
    reverted = true;
  }

  assert.ok(
    reverted,
    `${message}: expected the call to revert with Panic(${toHexCode(expectedCode)}), but it did not revert`,
  );

  const revert = findRevertedError(caught);
  assert.ok(
    revert,
    `${message}: expected a Panic revert, got ${describeError(caught)}`,
  );
  assert.equal(
    revert.data?.errorName,
    "Panic",
    `${message}: expected a Panic revert, got ${String(revert.data?.errorName)}`,
  );

  const code = revert.data?.args?.[0];
  assert.equal(
    typeof code,
    "bigint",
    `${message}: expected the Panic code to be a bigint, got ${typeof code}`,
  );
  assert.equal(
    code,
    expectedCode,
    `${message}: expected Panic(${toHexCode(expectedCode)}), got Panic(${toHexCode(code as bigint)})`,
  );
}

/**
 * Reads the logs of a transaction and decodes them against the given ABI.
 */
export async function readEventLogs<TAbi extends Abi>(params: {
  publicClient: PublicClient;
  abi: TAbi;
  hash: Hash;
}): Promise<ParseEventLogsReturnType<TAbi, undefined, true>> {
  const receipt = await params.publicClient.waitForTransactionReceipt({
    hash: params.hash,
  });
  return parseEventLogs({ abi: params.abi, logs: receipt.logs });
}

/**
 * Reads the logs of a transaction and keeps only the ones matching the given
 * event name.
 */
export async function readEventLogsOf<
  TAbi extends Abi,
  TEventName extends ContractEventName<TAbi>,
>(params: {
  publicClient: PublicClient;
  abi: TAbi;
  hash: Hash;
  eventName: TEventName;
}): Promise<ParseEventLogsReturnType<TAbi, TEventName, true>> {
  const receipt = await params.publicClient.waitForTransactionReceipt({
    hash: params.hash,
  });
  return parseEventLogs({
    abi: params.abi,
    logs: receipt.logs,
    eventName: params.eventName,
  });
}

/**
 * Sends the owner call that moves the workflow one step forward.
 */
async function callAdvanceStep(
  voting: VotingInstance,
  step: AdvanceStep,
  options: AdvanceOptions,
): Promise<Hash> {
  const { account } = options;
  switch (step) {
    case "startProposalsRegistering":
      return voting.write.startProposalsRegistering({ account });
    case "endProposalsRegistering":
      return voting.write.endProposalsRegistering({ account });
    case "startVotingSession":
      return voting.write.startVotingSession({ account });
    case "endVotingSession":
      return voting.write.endVotingSession({ account });
    case "tallyVotes":
      return voting.write.tallyVotes({ account });
  }
}

/**
 * Returns the wallet client of the connection, either the one bound to the
 * given account or the first one.
 */
async function resolveWalletClient(
  viem: HardhatViemHelpers,
  account?: Address,
): Promise<WalletClient> {
  const clients = await viem.getWalletClients();
  assert.ok(clients.length > 0, "the connection exposes no wallet client");

  if (account === undefined) {
    return clients[0];
  }

  const match = clients.find(
    (client) => client.account.address.toLowerCase() === account.toLowerCase(),
  );
  assert.ok(match, `the connection exposes no wallet client for ${account}`);
  return match;
}

/**
 * Walks the `cause` chain up to the ContractFunctionRevertedError, which
 * carries the decoded revert data.
 */
function findRevertedError(
  error: unknown,
): ContractFunctionRevertedError | undefined {
  let current: unknown = error;
  while (current !== undefined && current !== null) {
    if (current instanceof ContractFunctionRevertedError) {
      return current;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toHexCode(code: bigint): string {
  return `0x${code.toString(16)}`;
}
