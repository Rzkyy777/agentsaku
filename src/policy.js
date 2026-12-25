/**
 * AgentSaku policy guard.
 *
 * x402 lets an agent pay per HTTP request, but the protocol itself has no
 * spending policy: the only bound is the account balance. This module is the
 * missing layer. It evaluates a decoded 402 payment challenge BEFORE any
 * signature is produced, and rejects anything outside the owner's policy.
 *
 * Amounts are handled in the token's smallest unit (USDC on Stellar: 7
 * decimals, so 1 USDC = 10_000_000 base units) using BigInt, never floats.
 */

export class PolicyRejection extends Error {
  constructor(reasons, challenge) {
    super(`Policy guard rejected payment: ${reasons.join("; ")}`);
    this.name = "PolicyRejection";
    this.reasons = reasons;
    this.challenge = challenge;
  }
}

/**
 * Decode the base64 JSON carried in the PAYMENT-REQUIRED response header.
 * Returns the first `accepts` entry (the payment requirement), or null.
 */
export function decodeChallenge(headerValue) {
  if (!headerValue) return null;
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(headerValue, "base64").toString("utf8"));
  } catch {
    return null;
  }
  const accepts = Array.isArray(parsed.accepts) ? parsed.accepts : [];
  return accepts[0] ?? null;
}

/**
 * Evaluate one payment requirement against the policy.
 *
 * @param {object} req  Decoded accepts entry: {scheme, network, asset, amount, payTo, ...}
 * @param {object} policy
 * @param {string} policy.network            Only network the agent may pay on.
 * @param {string[]} policy.allowedAssets    SEP-41 contract IDs the agent may spend.
 * @param {string[]} policy.allowedRecipients  G... addresses the agent may pay.
 * @param {bigint} policy.maxPerCallBaseUnits  Hard cap for a single call.
 * @param {bigint} policy.maxDailyBaseUnits    Hard cap per UTC day.
 * @param {bigint} spentTodayBaseUnits       Already-settled spend today.
 * @returns {{ok: boolean, reasons: string[], amountBaseUnits: bigint|null}}
 */
export function evaluatePolicy(req, policy, spentTodayBaseUnits = 0n) {
  const reasons = [];
  if (!req || typeof req !== "object") {
    return { ok: false, reasons: ["missing or undecodable payment challenge"], amountBaseUnits: null };
  }

  if (req.scheme !== "exact") reasons.push(`scheme "${req.scheme}" is not "exact"`);
  if (req.network !== policy.network) {
    reasons.push(`network "${req.network}" is not allowlisted ("${policy.network}")`);
  }
  if (!policy.allowedAssets.includes(req.asset)) {
    reasons.push(`asset ${req.asset} is not allowlisted`);
  }
  if (!policy.allowedRecipients.includes(req.payTo)) {
    reasons.push(`recipient ${req.payTo} is not allowlisted`);
  }

  let amount = null;
  try {
    amount = BigInt(req.amount);
  } catch {
    reasons.push(`amount "${req.amount}" is not an integer in base units`);
  }
  if (amount !== null) {
    if (amount <= 0n) reasons.push("amount must be positive");
    if (amount > policy.maxPerCallBaseUnits) {
      reasons.push(
        `amount ${amount} base units exceeds per-call cap ${policy.maxPerCallBaseUnits}`,
      );
    }
    if (spentTodayBaseUnits + amount > policy.maxDailyBaseUnits) {
      reasons.push(
        `daily cap exceeded: spent ${spentTodayBaseUnits} + ${amount} > ${policy.maxDailyBaseUnits} base units`,
      );
    }
  }

  return { ok: reasons.length === 0, reasons, amountBaseUnits: amount };
}

/** Format base units as a human USDC amount (7 decimals). */
export function formatUsdc(baseUnits) {
  const v = BigInt(baseUnits);
  const whole = v / 10_000_000n;
  const frac = (v % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
}
