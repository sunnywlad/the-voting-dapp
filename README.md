# The Voting dApp

A voting app on Ethereum where anyone can create their own ballot, choose who may vote, and publish a result that everyone can check. For associations and small groups, and for developers who want a complete dApp to read.

**[Try the demo](https://the-voting-dapp.vercel.app)** on the Sepolia test network · [Watch the video](https://www.loom.com/share/548da9e676704bbb905ffbf5431eb925) (in French) · [Version française](README.fr.md)

## Why

In an online vote, the organiser usually controls the server that counts. Here a smart contract counts. Once a vote is cast, nobody can change it, the organiser included.

- **Your own ballot.** You create it in one transaction and become its only owner.
- **A full vote.** Register voters, collect up to three proposals per voter, vote, count. A tie leads to a new round, three at most. After that, the owner chooses among the leaders.
- **A public result.** Anyone can read the winner, without a wallet.
- **No server to trust.** The app rebuilds every list from the blockchain's events.

## Try it

**Online.** Open the [demo](https://the-voting-dapp.vercel.app). You can look around without a wallet. To create a ballot, connect one with some Sepolia test ETH.

**On your machine.** You need Node.js and npm. Test the contracts:

```bash
git clone https://github.com/sunnywlad/the-voting-dapp.git
cd the-voting-dapp/backend
npm ci
npx hardhat test
```

Run the front end, which talks to the contracts already on Sepolia:

```bash
cd ../frontend
npm ci
npm run dev
```

It reads three variables from `frontend/.env.local`:

```
NEXT_PUBLIC_PROJECT_ID=<Reown project id>
NEXT_PUBLIC_RPC_URL=<Sepolia RPC URL with a key, for example from Infura>
ETHERSCAN_API_KEY=<Etherscan key, used on the server only, for the search by date>
```

The browser sees the RPC URL. Use a read-only key and limit it to your own domain.

## How it works

| Part | Role |
|---|---|
| [`VotingFactory.sol`](backend/contracts/VotingFactory.sol) | Creates a ballot as a clone (EIP-1167), about 21 times cheaper than a full deployment |
| [`voting.sol`](backend/contracts/voting.sol) | One ballot: its phases, voters, proposals, votes and tie breaks |
| [`frontend/`](frontend) | Next.js, React, wagmi, viem and Reown. Each person sees only what they can do in the current phase |

Contracts on Sepolia, with verified source code: [factory](https://sepolia.etherscan.io/address/0x38b06dFefFE69d064C602D028e00cDb5406b27f8#code), [ballot](https://sepolia.etherscan.io/address/0x06A7d26B7eB92982Db2f795A9A063B4ECCb32d36#code).

The [design notes](docs/design-notes.md) explain the security choices, the gas savings and the problems found while building. The [contracts page](backend/README.md) covers tests and deployment.

## Status

- **48 contract tests pass**: 25 in Solidity, with fuzzing and an invariant, and 23 in TypeScript.
- **Test network only.** It has no external audit and is not meant for a vote with legal or financial stakes.
- **Votes are public.** Each voter's choice can be read on the blockchain.

## Credits and licence

Built by sunnywlad during the Alyra blockchain developer course. `voting.sol` is a hardened version of the course's reference contract.

MIT, as stated in the header of each contract.
