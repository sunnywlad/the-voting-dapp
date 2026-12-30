# Design notes

Why the contracts and the front end are built this way. The overview is in the [README](../README.md).

## Security

- **No loop at tally time.** The original `tallyVotes` looped over an unbounded array, which could exceed the block gas limit and freeze the ballot. The winner is now tracked on every vote, and `tallyVotes` only changes the status.
- **Tie breaks without a loop.** A round counter and a `voteCountsByRound` mapping give every round fresh counts at no storage cost. Eligibility for the next round is one comparison.
- **A limit on tie breaks.** After `MAX_ROUNDS = 3`, `resolveTie` lets the owner choose among the leaders. A persistent tie cannot freeze the ballot.
- **Clone safety.** Field initializers do not run on an EIP-1167 clone, so `initialize` sets the only live state and cannot run twice. The implementation contract belongs to a dead address and cannot pass for a real vote.
- **Atomic creation.** `createVoting()` clones and initializes in the same transaction, which closes any front-running window.
- **Phishing guard.** Anyone can emit the same events, so the front end checks `isFromFactory` and rejects a `/vote/<address>` route that the factory did not create.
- **Fixed owner.** Ownership cannot be transferred or renounced, so an abandoned session cannot freeze the workflow.
- **Harmless registration requests.** `requestRegistration` grants no right. It only feeds the owner's panel through an event.

Two choices are deliberate. A proposal has no length limit, because gas cost already limits it. The number of proposals has no global limit, only three per voter, because a global limit would let early voters block later ones.

## Gas

- **Clones instead of full deployments.** Creating a vote costs about 115k gas, against about 2.4M for a full deployment. Measured on a local Hardhat network.
- **Storage packing.** The winning proposal, its count and the number of tied leaders share one slot, so taking the lead costs one `SSTORE`. The owner, the round, the tie-break flag and the status share another one.
- **Custom errors** replace string-based `require`, including one `WrongWorkflowStatus(expected, current)` behind an `atStatus` modifier.
- **No stored vote count.** The front end rebuilds counts from the `Voted` logs.

## Reading the chain

- Public RPC providers limit `eth_getLogs` to 10,000 blocks per call, about 33 hours on Sepolia. The `getLogsChunked` helper splits any range into slices and reads them one after the other, because the provider also limits the request rate.
- Some public providers return an empty result instead of an error for blocks they do not index. A dApp can then show "no votes" when votes exist. This project uses a keyed RPC endpoint for that reason.
- `eth_getLogs` returns lowercase addresses, while decoded event arguments are checksummed. Every address used as a key goes through viem's `getAddress` first.
- The home page loads recent blocks only and fetches older ones on demand.

## Problems found while building

- **Votes that would have disappeared.** Each list first came from a single `getLogs` call, from the deployment block to the latest one. Past 10,000 blocks, the app would have stopped listing votes. Measuring the limits of live providers with `curl` showed the problem, and reading in slices solved it.
- **Black nodes on the globe.** Lightning CSS removes CSS variables that no rule uses, and it does not see SVG attributes. The scene colours now live in a TypeScript module.
- **Two copies of `@wagmi/core`.** An open peer dependency brought in two incompatible `Config` types. An npm `overrides` entry keeps a single one.
- **Calls without a signer.** An `eth_call` with no account uses the zero address, so every getter reserved for voters reverts. The front end passes the account, and reads a revert as "not a voter".

The [French notes](notes-de-conception.fr.md) cover the interface and the other problems.
