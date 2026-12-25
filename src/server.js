import "dotenv/config";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import {
  NETWORK,
  FACILITATOR_URL,
  USDC_TESTNET_CONTRACT,
  PRICE_PER_CALL,
  PRICE_PREMIUM,
} from "./config.js";
import { lookupPart, listParts } from "./parts.js";

/**
 * AgentSaku paid micro-API.
 *
 * Free routes describe the service; paid routes sit behind x402 middleware.
 * Settlement is delegated to the Built on Stellar facilitator (testnet),
 * which verifies the client's Soroban authorization entry and submits the
 * USDC transfer on-chain with sponsored fees.
 */
export function createApp({ payTo, facilitatorApiKey, facilitatorUrl = FACILITATOR_URL }) {
  if (!payTo) throw new Error("payTo (recipient G... address) is required");
  if (!facilitatorApiKey) throw new Error("facilitatorApiKey is required");

  const facilitator = new HTTPFacilitatorClient({
    url: facilitatorUrl,
    createAuthHeaders: async () => {
      const headers = { Authorization: `Bearer ${facilitatorApiKey}` };
      return { verify: headers, settle: headers, supported: headers };
    },
  });
  const resourceServer = new x402ResourceServer(facilitator).register(
    NETWORK,
    new ExactStellarScheme(),
  );

  const app = express();
  app.use(express.json());

  app.get("/", (_req, res) => {
    res.json({
      service: "AgentSaku parts-compatibility API",
      network: NETWORK,
      asset: { symbol: "USDC", contract: USDC_TESTNET_CONTRACT },
      paidRoutes: [
        { route: "GET /api/parts/compatibility?q=<code|name|bike>", price: PRICE_PER_CALL },
        { route: "GET /api/parts/premium-report?q=<code>", price: PRICE_PREMIUM },
      ],
      sampleParts: listParts(),
    });
  });
  app.get("/health", (_req, res) => res.json({ ok: true }));

  app.use(
    paymentMiddleware(
      {
        "GET /api/parts/compatibility": {
          accepts: [
            { scheme: "exact", price: PRICE_PER_CALL, network: NETWORK, payTo },
          ],
          description: "Motorcycle spare-part compatibility lookup for workshops",
        },
        "GET /api/parts/premium-report": {
          accepts: [
            { scheme: "exact", price: PRICE_PREMIUM, network: NETWORK, payTo },
          ],
          description: "Premium parts report (priced above the demo agent cap)",
        },
      },
      resourceServer,
    ),
  );

  app.get("/api/parts/compatibility", (req, res) => {
    const part = lookupPart(req.query.q);
    if (!part) {
      return res.status(404).json({
        found: false,
        query: req.query.q ?? null,
        hint: "Try a part code such as 23100-K81-N00",
      });
    }
    res.json({ found: true, ...part, source: "AgentSaku sample dataset (demo)" });
  });

  app.get("/api/parts/premium-report", (req, res) => {
    const part = lookupPart(req.query.q);
    res.json({
      found: Boolean(part),
      part,
      report: "Premium sourcing report placeholder for the demo dataset.",
    });
  });

  return app;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 4021);
  const app = createApp({
    payTo: process.env.RECIPIENT_PUBLIC_KEY,
    facilitatorApiKey: process.env.FACILITATOR_API_KEY,
  });
  app.listen(port, () => {
    console.log(`AgentSaku API listening on http://localhost:${port} (${NETWORK})`);
  });
}
