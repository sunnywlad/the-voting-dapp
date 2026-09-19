# The Voting dApp

*French version: [README.fr.md](README.fr.md).*

A decentralized voting platform on Ethereum: any address deploys its own ballot, manages its own whitelist, proposals and tie breaks, and the result stays readable by anyone, with or without a wallet.

## Links

- Live demo: https://the-voting-dapp.vercel.app
- Network: Sepolia
- Factory (verified): [`0x38b06dFefFE69d064C602D028e00cDb5406b27f8`](https://sepolia.etherscan.io/address/0x38b06dFefFE69d064C602D028e00cDb5406b27f8#code)
- Cloned implementation (verified): [`0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36`](https://sepolia.etherscan.io/address/0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36#code)

## Features

- Permissionless creation: any address deploys its own vote through the factory, with a single, immutable owner.
- Full lifecycle: voter registration, proposals (up to 3 per voter), voting, tallying.
- Tie breaking: up to 3 rounds among tied proposals; beyond that, the owner picks among the leaders.
- On-chain registration requests: an unregistered address can request access with a message capped at 140 bytes, approved from the owner's panel.
- Role and phase aware interface: only the actions available to the connected address's role and the current phase are exposed.
- Public result: the winner is readable by anyone, without a wallet.
- Client-side search: voters and proposals can be searched by address, author or date without any extra chain read, since the data is already held in memory from the event scans; date lookups go through a server route bridging block numbers and dates via the Etherscan V2 API.

## Architecture

Contracts (`backend/`): Hardhat 3, deployed with Ignition, verified on Etherscan, Blockscout and Sourcify.

- `voting.sol`: the hardened voting contract, phase-based workflow, incremental winner tracking, multi-round tie breaking, registration requests. Clonable via EIP-1167.
- `VotingFactory.sol`: ownerless; deploys its own implementation in the constructor; `createVoting()` clones and initializes atomically; `isFromFactory` mapping guards against phishing.

The chain is the database. There is no backend server and no indexer: the frontend reconstructs every list (votes, proposals, voters, registration requests) from on-chain events, with one chunked `getLogs` scan per event type (see Design decisions).

Frontend (`frontend/`): Next.js 16 (App Router), React 19, wagmi 2, viem 2, Reown AppKit, shadcn/ui, Tailwind CSS 4.

## Security

- DoS removed: the original `tallyVotes` looped over an unbounded array, which could exceed the block gas limit and freeze the ballot. The winner is now tracked incrementally on every vote, and `tallyVotes` only changes status, with no loop.
- Loop-free tie breaking: a round counter plus a `voteCountsByRound` mapping give every round a fresh counter at zero storage cost; eligibility for the next round is an O(1) comparison, never a rebuilt list.
- Bounded tie breaking: rounds are capped at `MAX_ROUNDS = 3`; beyond that, `resolveTie` lets the owner decide, so a persistent tie cannot freeze the ballot in an unbounded loop.
- Clone safety: field initializers do not run on an EIP-1167 clone, so the only live state (`currentRound = 1`) is set in `initialize`, which is guarded against re-initialization. The implementation contract itself is neutralized, its owner set to a dead address in the constructor so it cannot be passed off as a real vote.
- Atomic `createVoting()`: clone deployment and `initialize` happen in the same transaction, closing any front-running window.
- Anti-phishing guard: the `isFromFactory` mapping lets the frontend reject a `/vote/<address>` route pointing at a contract not created by the factory, since anyone can emit the same event shapes.
- Immutable owner: no `transferOwnership`, no renounce path, so an abandoned session cannot freeze the workflow.
- Harmless registration requests: `requestRegistration` is gated by phase and grants no right; it only feeds the owner's panel through an event.

Two deliberate design trade-offs on the contract side: there is no length cap on a proposal string, since gas cost is itself the limit; and there is no global cap on the number of proposals, only a per-voter cap of three, so that a global cap cannot become a censorship lever against voters who submit later.

## Gas

- Clones instead of full deployments: creating a vote through `createVoting()` costs about 115k gas (clone, `initialize`, factory registration and event), against about 2.4M for a full deployment of the implementation, roughly 21 times less. Measured on a local Hardhat network.
- Storage packing: `winningProposalID` (`uint128`), `winningCount` and `tiedLeadersCount` (`uint64` each) share one storage slot, so taking the lead costs a single `SSTORE` instead of three. `owner`, `currentRound`, the tie-break flag and `workflowStatus` share another slot, so `initialize` writes only once. The `Voter` struct fits in 32 bytes. Each bound is sized to the actual range it needs; a `uint64` vote counter, for instance, covers roughly 1.8e19 votes.
- Custom errors instead of string-based `require`, including a single `WrongWorkflowStatus(expected, current)` behind an `atStatus` modifier.
- No stored vote count: `Proposal.voteCount` was removed from storage; counts are rebuilt from `Voted` logs.
- Enriched events: `ProposalRegistered(id, proposer, description)` lets the frontend rebuild state from logs without per-id getters.
- RPC cost, separate from gas: the homepage loads only recent blocks, with older ones fetched on demand, so cost scales with what the user asks for rather than with the contract's age.

## Design decisions

- Public RPC providers cap `eth_getLogs` at 10,000 blocks per call. On Sepolia, at roughly 12 seconds per block, that window is about 33 hours, so a single unbounded query would have stopped returning results shortly after deployment. Event reads go through a `getLogsChunked` helper that splits any range into sequential slices of at most 10,000 blocks; slices run one after another rather than in parallel, because the RPC provider used here rate-limits `eth_getLogs` below two requests per second.
- Some public RPC providers return an empty result instead of an error when a query falls outside what they actually index, so a dApp built on one can silently show "no votes" even though data exists. The project uses a keyed RPC endpoint for this reason.
- `eth_getLogs` returns the log address in its raw, lowercase RPC form, while decoded event arguments come back checksummed. Comparing the two without normalizing produces silent lookup misses, so every address used as a map key or in a comparison is normalized with viem's `getAddress` at the point it enters the frontend.

## AI-assisted engineering

The project was built AI-assisted by design, with Claude Code, following a workflow I
designed and ran.

- **Plan first.** A nine-step architecture document was written before any code;
  construction followed it in order, backend then frontend.
- **Orchestration.** I led the design. A main model reviewed and dispatched each step
  to a Sonnet sub-agent, more than twenty dispatches in total, through a
  self-contained brief: verified current state, exact deliverable, known traps
  quoted verbatim, protected files listed.
- **Verification gates.** No agent reports before `hardhat compile` or `tsc` passes.
  APIs are checked against the installed packages, never against model memory.
  Each report states the files touched, the decisions taken and where every claim
  was verified. The orchestrator re-runs the checks on the diff, and I validate each
  step on a local replay before approving the next.
- **Ground truth over model memory.** RPC limits were measured with `curl` against
  live providers, which surfaced the 10,000-block cap and the silent `[]` responses
  described above, and led to the sequential pagination fix.
- **Measure before theorising.** Rendering and data bugs were diagnosed from measured
  values (DOM measurements through Claude in Chrome, console instrumentation), not
  from speculation.
- **Context hygiene.** Context was cleared between steps; a persistent project memory
  and a dated decision journal carried state across sessions.

## Tests

No automated test suite is in the repository yet; writing one is the next piece of work.

## Setup

### Backend (`backend/`)

```
npm install
npx hardhat compile
npx hardhat ignition deploy ignition/modules/Voting.ts --network sepolia
```

Requires the following configuration variables (Hardhat 3 configuration variables, set for instance with `npx hardhat keystore set <NAME>`): `SEPOLIA_RPC_URL`, `TESTWALLET_SEPOLIA_PRIVATE_KEY`, `ETHERSCAN_API_KEY`.

### Frontend (`frontend/`)

```
npm install
npm run dev
```

Environment variables (`frontend/.env.local`):

```
NEXT_PUBLIC_PROJECT_ID=<Reown project id>
NEXT_PUBLIC_RPC_URL=<keyed Sepolia RPC URL, e.g. Infura>
ETHERSCAN_API_KEY=<Etherscan API key, server side only>
```

`NEXT_PUBLIC_RPC_URL` is necessarily exposed, since the browser calls the RPC directly; it should be a read-only key restricted by the provider's origin allowlist. `ETHERSCAN_API_KEY` has no such allowlist option and is used strictly server side, behind an API route.
