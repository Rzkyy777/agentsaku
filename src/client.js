import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";
import { NETWORK } from "./config.js";
import { decodeChallenge, evaluatePolicy, PolicyRejection } from "./policy.js";

/**
 * Budget-guarded x402 client.
 *
 * The guard sits in the fetch layer underneath the x402 SDK: when the server
 * answers 402, the challenge is decoded and checked against the owner's
 * policy BEFORE the SDK is allowed to sign anything. A rejected challenge
 * throws PolicyRejection and no signature — and therefore no payment — is
 * ever produced. Only settled payments are written to the daily ledger.
 */
export function createGuardedClient({ secretKey, policy, ledger, fetchImpl = fetch }) {
  const signer = createEd25519Signer(secretKey, NETWORK);
  let lastChallenge = null;

  const guardedFetch = async (input, init) => {
    const response = await fetchImpl(input, init);
    if (response.status === 402) {
      const header =
        response.headers.get("payment-required") ??
        response.headers.get("PAYMENT-REQUIRED");
      lastChallenge = decodeChallenge(header);
      const verdict = evaluatePolicy(
        lastChallenge,
        policy,
        ledger ? ledger.spentTodayBaseUnits() : 0n,
      );
      if (!verdict.ok) throw new PolicyRejection(verdict.reasons, lastChallenge);
    }
    return response;
  };

  const fetchWithPayment = wrapFetchWithPaymentFromConfig(guardedFetch, {
    schemes: [{ network: NETWORK, client: new ExactStellarScheme(signer) }],
  });

  return {
    /** Pay for one URL if policy allows; returns {status, body, settlement, challenge}. */
    async pay(url) {
      lastChallenge = null;
      const response = await fetchWithPayment(url);
      const text = await response.text();
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
      let settlement = null;
      const settleHeader =
        response.headers.get("payment-response") ??
        response.headers.get("PAYMENT-RESPONSE");
      if (settleHeader) {
        try {
          settlement = decodePaymentResponseHeader(settleHeader);
        } catch {
          settlement = null;
        }
      }
      if (response.ok && settlement?.success && ledger && lastChallenge) {
        ledger.record({
          amountBaseUnits: BigInt(lastChallenge.amount),
          txHash: settlement.transaction,
          recipient: lastChallenge.payTo,
        });
      }
      return { status: response.status, body, settlement, challenge: lastChallenge };
    },
  };
}
