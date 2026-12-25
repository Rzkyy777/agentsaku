# AgentSaku — budget-guarded x402 micropayments for AI agents on Stellar

**AgentSaku** ("saku" = pocket/wallet in Indonesian) is a pay-per-request API
plus a budget-guarded agent client, built for **Stellar Hacks: Full Orbit**.

AI agents can now pay for APIs per HTTP request with the
[x402 protocol](https://developers.stellar.org/docs/build/agentic-payments/x402)
on Stellar — no accounts, no API keys, settlement in ~5 seconds. But x402 has
**no spending policy layer**: the only bound on an agent's spending is its
account balance. A misconfigured or prompt-injected agent can drain its wallet
one micropayment at a time.

AgentSaku adds the missing guardrail, and proves it against a real paid API:

- **Paid micro-API** (Express + `@x402/express`): motorcycle spare-part
  compatibility lookups for Indonesian workshops — the kind of data a
  micro-merchant's agent would buy per lookup instead of maintaining its own
  database. Priced at **$0.001 per request**, paid in testnet USDC.
- **Policy-guarded client** (`@x402/fetch` + `@x402/stellar`): before any
  signature is produced, the 402 challenge is decoded and checked against the
  owner's policy — per-call cap, daily cap (persisted locally), and allowlists
  for network, asset contract, and recipient. Anything outside policy is
  rejected **before signing**, so no payment can exist.
- **Independent on-chain verification**: after settlement, the client reads
  the SEP-41 `transfer` contract event from Soroban RPC and matches payer,
  recipient, asset, and amount against what it agreed to pay.

## Verified on Stellar testnet

| Item | Value |
| --- | --- |
| Network | `stellar:testnet` |
| Asset | USDC (SEP-41 contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) |
| Facilitator | Built on Stellar (OpenZeppelin) testnet — `https://channels.openzeppelin.com/x402/testnet`, sponsored fees |
| Demo payer (agent) | `GDEZISCRC4GQME6VEZYYPP7ZFUOTDANHHNJPDOQRJTQJQBY42PLKAHCU` |
| Demo recipient (API) | `GAQJNJGQZJCZ2P2BGGJBFFXD5M7TPTGYUR6TTHTE7YTF3O7FEP3ZY5QN` |
| Settlement tx #1 | [`18310d2deaf892bd97056b4a1fc7bd8432535ba0f3491879714eb5a3b3a10adf`](https://stellar.expert/explorer/testnet/tx/18310d2deaf892bd97056b4a1fc7bd8432535ba0f3491879714eb5a3b3a10adf) — 0.001 USDC, ledger 6438318 |
| Settlement tx #2 | [`6476a0450c2d6f9ac1422a00df46df0d82eaba83335de1d0176746f3505fa1a9`](https://stellar.expert/explorer/testnet/tx/6476a0450c2d6f9ac1422a00df46df0d82eaba83335de1d0176746f3505fa1a9) — 0.001 USDC, ledger 6438330 |

Both settlements were verified from the on-chain `transfer` event
(payer → recipient, 10000 base units = 0.001 USDC at 7 decimals), not just
from the HTTP response.

## How it works

```
agent client                          API server                 facilitator / Stellar
     |  GET /api/parts/compatibility       |                              |
     |------------------------------------>|  402 + PAYMENT-REQUIRED      |
     |<------------------------------------|  (amount, asset, payTo, net) |
     |  POLICY GUARD: caps + allowlists    |                              |
     |  reject -> throw, never sign        |                              |
     |  sign Soroban auth entry            |                              |
     |  GET + PAYMENT-SIGNATURE            |  /verify + /settle           |
     |------------------------------------>|----------------------------->|
     |  200 + data + PAYMENT-RESPONSE      |  USDC transfer on-chain      |
     |<------------------------------------|                              |
     |  verify transfer event via RPC      |                              |
     |  record spend in daily ledger       |                              |
```

The guard lives in the fetch layer *underneath* the x402 SDK
(`src/client.js`): the SDK only receives the 402 response after the policy
check passes, so a rejected challenge never reaches the signer.

Policy rules (`src/policy.js`, amounts in base units via `BigInt`, never floats):

- scheme must be `exact`, network must be allowlisted (`stellar:testnet`)
- asset contract and recipient must be allowlisted
- amount must be positive, ≤ per-call cap, and ≤ remaining daily budget
- only settled payments consume the daily budget (`src/ledger.js`)

## Run it from scratch (testnet, $0)

Requires Node.js 22+.

```bash
npm install
npm run setup:testnet   # creates YOUR OWN throwaway testnet accounts,
                        # Friendbot-funds them, opens USDC trustlines,
                        # swaps a little testnet XLM -> 2 testnet USDC,
                        # generates a facilitator testnet API key.
                        # Secrets go to .env (mode 600, gitignored).
npm test                # policy guard unit tests
npm run demo            # unpaid 402 -> guarded payment -> on-chain verify
                        # -> over-cap route rejected before signing
npm start               # run the paid API standalone (PORT, default 4021)
```

Never reuse anyone else's keys — `setup:testnet` generates fresh testnet
accounts for you. `.env.example` documents the variables.

### Demo output (abridged, real run)

```
1) Unpaid request -> HTTP 402 (payment terms in PAYMENT-REQUIRED header)

2) Guarded payment -> HTTP 200
   data: {"found":true,"code":"23100-K81-N00","name":"Piece slider set (Beat K81)",...}
   paid 0.001 USDC, settlement tx: 6476a045...
   on-chain verify: successful=true ledger=6438330 transfer matches payer/recipient/amount=true

3) Premium route ($0.05) with per-call cap 0.01 USDC:
   rejected before signing, no money moved: amount 500000 base units exceeds per-call cap 100000
```

## Project layout

```
src/config.js    network, facilitator, USDC contract constants (testnet only)
src/policy.js    challenge decoding + policy evaluation (pure, unit-tested)
src/ledger.js    persistent daily-spend ledger (settled payments only)
src/client.js    budget-guarded x402 client
src/server.js    paid Express API (x402 middleware)
src/parts.js     sample spare-part dataset (demo data, see limitations)
src/verify.js    on-chain settlement verification via Horizon + Soroban RPC
scripts/setup-testnet.mjs   account/funding/trustline/USDC/key bootstrap
scripts/demo.mjs            end-to-end demo
test/policy.test.mjs        policy + ledger tests (node:test)
```

## Limitations — honest scope

- **Testnet only.** Do not point this at mainnet or real funds. The policy
  guard is a client-side control; a compromised host or leaked secret key
  bypasses it. Production use would want smart-account spending limits
  on-chain, not just client policy.
- The spare-part dataset is a small hand-curated sample (Honda Beat family)
  to prove the flow with realistic micro-merchant data — it is not a
  production parts catalog.
- The daily ledger is a local JSON file (single agent process). A fleet of
  agents would need a shared, atomic budget store.
- Settlement relies on the hosted Built on Stellar facilitator; it sees
  payments before the network does, which is a trust decision.

## License

MIT
