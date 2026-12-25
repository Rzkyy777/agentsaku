/**
 * AgentSaku end-to-end demo (Stellar testnet).
 *
 * 1. Unpaid request            -> HTTP 402 with payment terms
 * 2. Guarded agent pays $0.001 -> compatibility data + settlement tx hash,
 *                                 verified independently on-chain
 * 3. Premium route at $0.05    -> policy guard rejects BEFORE signing,
 *                                 no money moves
 *
 * Run `npm run setup:testnet` once first.
 */
import "dotenv/config";
import { createApp } from "../src/server.js";
import { createGuardedClient } from "../src/client.js";
import { DailyLedger } from "../src/ledger.js";
import { verifySettlement } from "../src/verify.js";
import { formatUsdc, PolicyRejection } from "../src/policy.js";
import { NETWORK, USDC_TESTNET_CONTRACT } from "../src/config.js";

const {
  PAYER_SECRET_KEY,
  PAYER_PUBLIC_KEY,
  RECIPIENT_PUBLIC_KEY,
  FACILITATOR_API_KEY,
} = process.env;
if (!PAYER_SECRET_KEY || !RECIPIENT_PUBLIC_KEY || !FACILITATOR_API_KEY) {
  console.error("Missing .env values. Run: npm run setup:testnet");
  process.exit(1);
}

const app = createApp({ payTo: RECIPIENT_PUBLIC_KEY, facilitatorApiKey: FACILITATOR_API_KEY });
const server = app.listen(0);
const base = `http://127.0.0.1:${server.address().port}`;

try {
  console.log("== AgentSaku demo (Stellar testnet) ==");
  console.log(`payer agent : ${PAYER_PUBLIC_KEY}`);
  console.log(`API recipient: ${RECIPIENT_PUBLIC_KEY}`);

  const unpaid = await fetch(`${base}/api/parts/compatibility?q=23100-K81-N00`);
  console.log(`\n1) Unpaid request -> HTTP ${unpaid.status} (payment terms in PAYMENT-REQUIRED header)`);

  const ledger = new DailyLedger(new URL("../.agentsaku-ledger.json", import.meta.url).pathname);
  const policy = {
    network: NETWORK,
    allowedAssets: [USDC_TESTNET_CONTRACT],
    allowedRecipients: [RECIPIENT_PUBLIC_KEY],
    maxPerCallBaseUnits: 100_000n, // 0.01 USDC
    maxDailyBaseUnits: 1_000_000n, // 0.10 USDC per UTC day
  };
  const client = createGuardedClient({ secretKey: PAYER_SECRET_KEY, policy, ledger });

  const paid = await client.pay(`${base}/api/parts/compatibility?q=23100-K81-N00`);
  console.log(`\n2) Guarded payment -> HTTP ${paid.status}`);
  console.log("   data:", JSON.stringify(paid.body));
  console.log(
    `   paid ${formatUsdc(paid.challenge.amount)} USDC, settlement tx: ${paid.settlement?.transaction}`,
  );

  const proof = await verifySettlement(paid.settlement.transaction, {
    payer: PAYER_PUBLIC_KEY,
    recipient: RECIPIENT_PUBLIC_KEY,
    amountBaseUnits: paid.challenge.amount,
  });
  console.log(
    `   on-chain verify: successful=${proof.successful} ledger=${proof.ledger} ` +
      `transfer matches payer/recipient/amount=${proof.matchesExpectedPayment}`,
  );
  console.log(`   explorer: https://stellar.expert/explorer/testnet/tx/${paid.settlement.transaction}`);

  console.log("\n3) Premium route ($0.05) with per-call cap 0.01 USDC:");
  try {
    await client.pay(`${base}/api/parts/premium-report?q=23100-K81-N00`);
    console.log("   UNEXPECTED: payment went through");
    process.exitCode = 1;
  } catch (err) {
    if (err instanceof PolicyRejection) {
      console.log(`   rejected before signing, no money moved: ${err.reasons.join("; ")}`);
    } else {
      throw err;
    }
  }

  console.log(
    `\nDaily ledger: spent today ${formatUsdc(ledger.spentTodayBaseUnits())} USDC ` +
      `of ${formatUsdc(policy.maxDailyBaseUnits)} USDC cap.`,
  );
} finally {
  server.close();
}
