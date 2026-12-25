/**
 * One-time Stellar TESTNET setup for AgentSaku. Creates two throwaway
 * testnet accounts (payer agent + API recipient), funds them with Friendbot,
 * opens USDC trustlines, swaps a little testnet XLM into testnet USDC for
 * the payer via a path payment, and generates a facilitator testnet API key.
 *
 * Secrets are written only to .env (mode 600, gitignored) and never printed.
 * Safe to re-run: existing accounts/keys in .env are reused, and every step
 * checks on-chain state first. Network calls retry with backoff because
 * testnet endpoints (and some proxies) drop sockets occasionally.
 */
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import {
  Keypair,
  Account,
  TransactionBuilder,
  Operation,
  Asset,
  BASE_FEE,
} from "@stellar/stellar-sdk";
import {
  NETWORK_PASSPHRASE,
  HORIZON_URL,
  FRIENDBOT_URL,
  FACILITATOR_KEYGEN_URL,
  USDC_TESTNET_ISSUER,
} from "../src/config.js";

const ENV_PATH = new URL("../.env", import.meta.url).pathname;
const USDC = new Asset("USDC", USDC_TESTNET_ISSUER);
const TARGET_USDC = "2"; // enough for ~2000 demo calls at $0.001

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchRetry(url, init = {}, attempts = 5) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
    } catch (err) {
      lastErr = err;
      console.log(`  network retry ${i + 1}/${attempts} for ${new URL(url).host}: ${err.cause?.code ?? err.message}`);
      await sleep(2000 * (i + 1));
    }
  }
  throw lastErr;
}

async function horizonGet(path) {
  const res = await fetchRetry(`${HORIZON_URL}${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Horizon GET ${path} -> HTTP ${res.status}`);
  return res.json();
}

function loadEnv() {
  const env = {};
  if (existsSync(ENV_PATH)) {
    for (const line of readFileSync(ENV_PATH, "utf8").split("\n")) {
      const m = line.match(/^([A-Z_]+)=(.*)$/);
      if (m) env[m[1]] = m[2];
    }
  }
  return env;
}

function saveEnv(env) {
  const body = Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  writeFileSync(ENV_PATH, body + "\n", { mode: 0o600 });
  chmodSync(ENV_PATH, 0o600);
}

async function accountState(publicKey) {
  return horizonGet(`/accounts/${publicKey}`);
}

async function balances(publicKey) {
  const state = await accountState(publicKey);
  const out = {};
  for (const b of state?.balances ?? []) {
    out[b.asset_type === "native" ? "XLM" : b.asset_code] = b.balance;
  }
  return out;
}

async function friendbot(publicKey) {
  if (await accountState(publicKey)) return; // already funded
  const res = await fetchRetry(`${FRIENDBOT_URL}?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok && res.status !== 400) {
    throw new Error(`Friendbot failed for ${publicKey}: HTTP ${res.status}`);
  }
  for (let i = 0; i < 10; i++) {
    if (await accountState(publicKey)) return;
    await sleep(2000);
  }
  throw new Error(`Account ${publicKey} not visible after Friendbot funding`);
}

async function submit(keypair, buildOps) {
  const state = await accountState(keypair.publicKey());
  const account = new Account(keypair.publicKey(), state.sequence);
  const builder = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASE,
  });
  buildOps(builder);
  const tx = builder.setTimeout(180).build();
  tx.sign(keypair);
  const hash = tx.hash().toString("hex");

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const res = await fetch(`${HORIZON_URL}/transactions`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ tx: tx.toXDR() }),
        signal: AbortSignal.timeout(60_000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body;
      const codes = body?.extras?.result_codes;
      // A previous attempt may have landed despite a dropped socket.
      if (JSON.stringify(codes ?? "").includes("tx_bad_seq")) {
        const existing = await horizonGet(`/transactions/${hash}`);
        if (existing?.successful) return existing;
      }
      throw new Error(
        `Horizon submit failed HTTP ${res.status}: ${JSON.stringify(codes ?? body).slice(0, 300)}`,
      );
    } catch (err) {
      if (err.message.startsWith("Horizon submit failed")) throw err;
      console.log(`  submit retry ${attempt + 1}/5: ${err.cause?.code ?? err.message}`);
      const existing = await horizonGet(`/transactions/${hash}`).catch(() => null);
      if (existing?.successful) return existing;
      await sleep(3000 * (attempt + 1));
    }
  }
  throw new Error(`Submit failed after retries (tx ${hash})`);
}

async function ensureTrustline(keypair) {
  const state = await accountState(keypair.publicKey());
  const has = state.balances.some(
    (b) => b.asset_code === "USDC" && b.asset_issuer === USDC_TESTNET_ISSUER,
  );
  if (!has) {
    await submit(keypair, (b) => b.addOperation(Operation.changeTrust({ asset: USDC })));
    console.log(`  trustline USDC opened for ${keypair.publicKey()}`);
  }
}

async function ensureUsdc(keypair) {
  const bal = await balances(keypair.publicKey());
  if (Number(bal.USDC ?? 0) >= Number(TARGET_USDC)) return;
  const params = new URLSearchParams({
    source_assets: "native",
    destination_asset_type: "credit_alphanum4",
    destination_asset_code: "USDC",
    destination_asset_issuer: USDC_TESTNET_ISSUER,
    destination_amount: TARGET_USDC,
  });
  const paths = await horizonGet(`/paths/strict-receive?${params}`);
  if (!paths?._embedded?.records?.length) {
    throw new Error("No XLM->USDC path found on testnet DEX");
  }
  const best = paths._embedded.records[0];
  const sendMax = (Number(best.source_amount) * 1.5).toFixed(7);
  console.log(`  swapping ~${best.source_amount} XLM (max ${sendMax}) -> ${TARGET_USDC} USDC (testnet)`);
  await submit(keypair, (b) =>
    b.addOperation(
      Operation.pathPaymentStrictReceive({
        sendAsset: Asset.native(),
        sendMax,
        destination: keypair.publicKey(),
        destAsset: USDC,
        destAmount: TARGET_USDC,
        path: best.path.map((p) =>
          p.asset_type === "native" ? Asset.native() : new Asset(p.asset_code, p.asset_issuer),
        ),
      }),
    ),
  );
}

async function ensureFacilitatorKey(env) {
  if (env.FACILITATOR_API_KEY) return;
  const res = await fetchRetry(FACILITATOR_KEYGEN_URL);
  if (!res.ok) throw new Error(`Facilitator keygen failed: HTTP ${res.status}`);
  const text = await res.text();
  let key = null;
  try {
    const json = JSON.parse(text);
    key = json.apiKey ?? json.api_key ?? json.key ?? json.token ?? null;
    if (!key) {
      throw new Error(
        `Unexpected keygen response shape (fields: ${Object.keys(json).join(", ")})`,
      );
    }
  } catch (err) {
    if (err.message.startsWith("Unexpected")) throw err;
    key = text.trim();
  }
  if (!key || key.length < 8) throw new Error("Facilitator keygen returned an empty key");
  env.FACILITATOR_API_KEY = key;
  console.log("  facilitator testnet API key generated (stored in .env, not shown)");
}

process.on("unhandledRejection", (err) => {
  console.error("SETUP FAILED:", err?.message ?? err);
  process.exit(1);
});

const env = loadEnv();
for (const role of ["PAYER", "RECIPIENT"]) {
  if (!env[`${role}_SECRET_KEY`]) {
    const kp = Keypair.random();
    env[`${role}_SECRET_KEY`] = kp.secret();
    env[`${role}_PUBLIC_KEY`] = kp.publicKey();
    console.log(`generated ${role.toLowerCase()} testnet account ${kp.publicKey()}`);
  }
}
saveEnv(env);

for (const role of ["PAYER", "RECIPIENT"]) {
  const kp = Keypair.fromSecret(env[`${role}_SECRET_KEY`]);
  console.log(`${role}: ${kp.publicKey()}`);
  await friendbot(kp.publicKey());
  await ensureTrustline(kp);
}
await ensureUsdc(Keypair.fromSecret(env.PAYER_SECRET_KEY));
await ensureFacilitatorKey(env);
saveEnv(env);

for (const role of ["PAYER", "RECIPIENT"]) {
  console.log(`${role} balances:`, await balances(env[`${role}_PUBLIC_KEY`]));
}
console.log("Setup complete. Secrets are in .env (mode 600, gitignored).");
