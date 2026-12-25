// Shared constants for AgentSaku. Testnet only — this project never touches mainnet.
export const NETWORK = "stellar:testnet";
export const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const SOROBAN_RPC_URL = "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const FACILITATOR_URL = "https://channels.openzeppelin.com/x402/testnet";
export const FACILITATOR_KEYGEN_URL = "https://channels.openzeppelin.com/testnet/gen";

// Circle testnet USDC on Stellar (SEP-41 / Stellar Asset Contract).
export const USDC_TESTNET_CONTRACT =
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export const USDC_TESTNET_ISSUER =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC_DECIMALS = 7;

export const PRICE_PER_CALL = "$0.001"; // paid compatibility lookup
export const PRICE_PREMIUM = "$0.05"; // deliberately above the demo agent's per-call cap
