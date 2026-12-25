import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluatePolicy, decodeChallenge, formatUsdc } from "../src/policy.js";
import { DailyLedger } from "../src/ledger.js";
import { lookupPart } from "../src/parts.js";
import { NETWORK, USDC_TESTNET_CONTRACT } from "../src/config.js";

const RECIPIENT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const policy = {
  network: NETWORK,
  allowedAssets: [USDC_TESTNET_CONTRACT],
  allowedRecipients: [RECIPIENT],
  maxPerCallBaseUnits: 100_000n, // 0.01 USDC
  maxDailyBaseUnits: 1_000_000n, // 0.10 USDC
};
const good = {
  scheme: "exact",
  network: NETWORK,
  asset: USDC_TESTNET_CONTRACT,
  amount: "10000", // 0.001 USDC
  payTo: RECIPIENT,
};

test("allows a compliant $0.001 challenge", () => {
  const v = evaluatePolicy(good, policy, 0n);
  assert.equal(v.ok, true);
  assert.equal(v.amountBaseUnits, 10_000n);
});

test("rejects amount above per-call cap", () => {
  const v = evaluatePolicy({ ...good, amount: "500000" }, policy, 0n);
  assert.equal(v.ok, false);
  assert.match(v.reasons.join(" "), /per-call cap/);
});

test("rejects when daily cap would be exceeded", () => {
  const v = evaluatePolicy(good, policy, 995_000n);
  assert.equal(v.ok, false);
  assert.match(v.reasons.join(" "), /daily cap/);
});

test("rejects non-allowlisted recipient", () => {
  const v = evaluatePolicy(
    { ...good, payTo: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB" },
    policy,
    0n,
  );
  assert.equal(v.ok, false);
  assert.match(v.reasons.join(" "), /recipient/);
});

test("rejects non-allowlisted asset", () => {
  const v = evaluatePolicy({ ...good, asset: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM" }, policy, 0n);
  assert.equal(v.ok, false);
  assert.match(v.reasons.join(" "), /asset/);
});

test("rejects wrong network (mainnet challenge)", () => {
  const v = evaluatePolicy({ ...good, network: "stellar:pubnet" }, policy, 0n);
  assert.equal(v.ok, false);
  assert.match(v.reasons.join(" "), /network/);
});

test("rejects missing/garbage challenge", () => {
  assert.equal(evaluatePolicy(null, policy, 0n).ok, false);
  assert.equal(decodeChallenge("not-base64-json"), null);
  assert.equal(decodeChallenge(undefined), null);
});

test("decodes a real-shaped PAYMENT-REQUIRED header", () => {
  const header = Buffer.from(JSON.stringify({ accepts: [good] })).toString("base64");
  assert.deepEqual(decodeChallenge(header), good);
});

test("daily ledger persists settled spend across instances", () => {
  const file = join(mkdtempSync(join(tmpdir(), "agentsaku-")), "ledger.json");
  const a = new DailyLedger(file);
  assert.equal(a.spentTodayBaseUnits(), 0n);
  a.record({ amountBaseUnits: 10_000n, txHash: "abc", recipient: RECIPIENT });
  const b = new DailyLedger(file);
  assert.equal(b.spentTodayBaseUnits(), 10_000n);
});

test("parts lookup finds sample data and misses cleanly", () => {
  assert.equal(lookupPart("23100-K81-N00").name.includes("slider"), true);
  assert.equal(lookupPart("nonexistent-thing"), null);
});

test("formatUsdc renders base units", () => {
  assert.equal(formatUsdc(10_000n), "0.001");
  assert.equal(formatUsdc(10_000_000n), "1");
});
