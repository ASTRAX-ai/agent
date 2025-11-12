import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import * as dotenv from "dotenv";
import { KeypairWallet, SolanaAgentKit } from "solana-agent-kit";
import aiTests from "./agentTests";
import programmaticTests from "./programmaticTests";
import { chooseMode, rl } from "./utils";

dotenv.config();

const keyPair = Keypair.fromSecretKey(
  bs58.decode(process.env.SOLANA_PRIVATE_KEY!),
);
const wallet = new KeypairWallet(keyPair, process.env.RPC_URL!);

const agent = new SolanaAgentKit(wallet, process.env.RPC_URL!, {
  OPENAI_API_KEY: process.env.OPENAI_API_KEY!,
});

async function main() {
  const mode = await chooseMode();
  if (mode === "agent") await aiTests(agent);
  else await programmaticTests(agent);
  rl.close();
}

main();
