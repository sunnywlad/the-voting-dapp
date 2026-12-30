# Contracts

The two contracts of the [Voting dApp](../README.md), built with Hardhat 3.

- [`voting.sol`](contracts/voting.sol): one ballot, from registration to the result.
- [`VotingFactory.sol`](contracts/VotingFactory.sol): creates a ballot for anyone, as a cheap clone.

```bash
npm ci
npx hardhat test             # full suite
npx hardhat test solidity    # Solidity only: unit tests, fuzzing and invariants
npx hardhat test nodejs      # TypeScript only
```

Deploy to Sepolia:

```bash
npx hardhat ignition deploy ignition/modules/Voting.ts --network sepolia
```

The deployment needs three configuration variables: `SEPOLIA_RPC_URL`, `TESTWALLET_SEPOLIA_PRIVATE_KEY` and `ETHERSCAN_API_KEY`. Set each one with `npx hardhat keystore set <NAME>`.
