// Enregistre un électeur sur le node local, en attendant le bouton addVoter de l'Étape 5.
// Usage : node scripts/add-voter.mjs [adresse]   (défaut : compte Hardhat n°1)
import { createWalletClient, createPublicClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { hardhat } from "viem/chains";

const contractAddress = "0x5fbdb2315678afecb367f032d93f642f64180aa3";
const abi = [
  {
    type: "function",
    name: "addVoter",
    stateMutability: "nonpayable",
    inputs: [{ name: "_addr", type: "address" }],
    outputs: [],
  },
];

// Compte Hardhat n°0 (le déployeur / owner), clé publique de test connue.
const owner = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
);
const voter = process.argv[2] ?? "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

const transport = http("http://127.0.0.1:8545");
const walletClient = createWalletClient({ account: owner, chain: hardhat, transport });
const publicClient = createPublicClient({ chain: hardhat, transport });

const hash = await walletClient.writeContract({
  address: contractAddress,
  abi,
  functionName: "addVoter",
  args: [voter],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
console.log(`addVoter(${voter}) : ${receipt.status}`);
