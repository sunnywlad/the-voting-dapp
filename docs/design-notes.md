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

## Working with AI agents

The project was built with Claude Code, following a workflow designed for it:

- **Plan first.** A nine-step [architecture document](architecture.md) came before any code.
- **One agent per step.** A main model reviewed the work and gave each step to a sub-agent, with a written brief: current state, exact deliverable, known traps, protected files.
- **Checks before reports.** No agent reported before `hardhat compile` or `tsc` passed. The main model ran the checks again on the diff, then each step was approved on a local replay.
- **Measure before guessing.** RPC limits were measured with `curl` on live providers. This is how the 10,000-block limit and the silent empty results were found.

The dated [journal](journal.md) and the agent's [project memory](memory.md) are published as they were written, in French.
