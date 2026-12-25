import { Horizon, rpc, scValToNative, StrKey } from "@stellar/stellar-sdk";
import { HORIZON_URL, SOROBAN_RPC_URL, USDC_TESTNET_CONTRACT } from "./config.js";

/**
 * Independently verify a settlement transaction on Stellar testnet.
 *
 * Horizon confirms the transaction succeeded; the Soroban RPC transaction
 * events carry the SEP-41 `transfer` contract event, which names the payer,
 * recipient, asset and amount. We match all of them against what the agent
 * agreed to pay — a success flag alone does not prove who got paid.
 */
export async function verifySettlement(txHash, { payer, recipient, amountBaseUnits }) {
  const horizon = new Horizon.Server(HORIZON_URL);
  const tx = await horizon.transactions().transaction(txHash).call();

  const server = new rpc.Server(SOROBAN_RPC_URL);
  const result = await server.getTransaction(txHash);

  const transfers = [];
  for (const group of result.events?.contractEventsXdr ?? []) {
    for (const event of Array.isArray(group) ? group : [group]) {
      const body = event.body?.v0;
      if (!body?.topics?.length) continue;
      const topics = body.topics.map((t) => String(scValToNative(t)));
      if (topics[0] !== "transfer") continue;
      transfers.push({
        contractId: event.contractId
          ? StrKey.encodeContract(Buffer.from(event.contractId.toString(), "hex"))
          : null,
        from: topics[1],
        to: topics[2],
        asset: topics[3] ?? null,
        amountBaseUnits: BigInt(scValToNative(body.data)).toString(),
      });
    }
  }

  const match = transfers.find(
    (t) =>
      t.contractId === USDC_TESTNET_CONTRACT &&
      t.from === payer &&
      t.to === recipient &&
      t.amountBaseUnits === BigInt(amountBaseUnits).toString(),
  );

  return {
    txHash,
    successful: Boolean(tx.successful),
    ledger: tx.ledger_attr ?? tx.ledger,
    createdAt: tx.created_at,
    assetContract: USDC_TESTNET_CONTRACT,
    transfers,
    matchesExpectedPayment: Boolean(match),
    expected: { payer, recipient, amountBaseUnits: BigInt(amountBaseUnits).toString() },
  };
}
