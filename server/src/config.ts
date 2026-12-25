import { z } from "zod";

const CONTRACT_ID = /^C[A-Z2-7]{55}$/;
const ACCOUNT_ID = /^G[A-Z2-7]{55}$/;
const ADDRESS = /^[GC][A-Z2-7]{55}$/;
const SECRET_SEED = /^S[A-Z2-7]{55}$/;
const DECIMAL = /^\d+(\.\d+)?$/;
const DURATION = /^\d+(?:\.\d+)?\s*(?:ms|s|m|h|d)$/i;

const ConfigSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  STELLAR_NETWORK: z.enum(["local", "testnet", "mainnet"]).default("testnet"),
  STELLAR_RPC_URL: z.string().url().default("https://soroban-testnet.stellar.org"),
  TOKEN_CODE: z.string().min(1).default("USDC"),
  TOKEN_DECIMALS: z.coerce.number().int().min(0).max(18).default(7),
  TOKEN_CONTRACT: z.string().regex(CONTRACT_ID).optional(),
  PRICE_PER_TOKEN_USDC: z.string().regex(DECIMAL).default("0.0001"),
  PRICE_PER_SECOND_USDC: z.string().regex(DECIMAL).default("0.004"),
  PRICE_PER_ITEM_USDC: z.string().regex(DECIMAL).default("0.002"),
  CHANNEL_CONTRACT: z.string().regex(CONTRACT_ID).optional(),
  OWNER_ADDRESS: z.string().regex(ACCOUNT_ID).optional(),
  MERCHANT_ADDRESS: z.string().regex(ACCOUNT_ID).optional(),
  COMMITMENT_PUBLIC_KEY: z.string().regex(/^[0-9a-f]{64}$/).optional(),
  MPP_SECRET_KEY: z.string().min(16).optional(),
  /** Merchant account that signs and pays for on-chain settlement claims. */
  MERCHANT_SECRET_KEY: z.string().regex(SECRET_SEED).optional(),
  /** Hosted operator fee in basis points, fixed in the next channel deployment. */
  OPERATOR_FEE_BPS: z.coerce.number().int().min(0).max(10_000).default(25),
  OPERATOR_FEE_ADDRESS: z.string().regex(ADDRESS).optional(),
  /** Accrued fees below this amount are waived on close or refund. */
  FEE_SWEEP_MIN_USDC: z.string().regex(DECIMAL).default("1"),
  /** Sponsor key for fee-bump transactions. Disabled when unset. */
  FEE_BUMP_SECRET_KEY: z.string().regex(SECRET_SEED).optional(),
  DEMO_BUDGET_USDC: z.string().regex(DECIMAL).default("0.02"),
  DEMO_TOKEN_INTERVAL_MS: z.coerce.number().int().min(0).max(5_000).default(35),
  DEMO_SECOND_INTERVAL_MS: z.coerce.number().int().min(0).max(5_000).default(1_000),
  DEMO_TOKENS_PER_SECOND: z.coerce.number().int().min(1).max(1_000).default(25),
  DEMO_HEARTBEAT_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(1_500),
  MODEL_BASE_URL: z.string().url().optional(),
  MODEL_API_KEY: z.string().min(1).optional(),
  MODEL_NAME: z.string().min(1).default("gpt-4o-mini"),
  MODEL_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(120_000).default(20_000),
  DEMO_STATE_PATH: z.string().min(1).optional(),
  DEMO_COMMITMENT_SECRET: z.string().regex(SECRET_SEED).optional(),
  DEMO_CHANNEL_ADDRESS: z.string().regex(CONTRACT_ID).optional(),
  X402_MAX_PER_PAYMENT_USDC: z.string().regex(DECIMAL).optional(),
  X402_MAX_CUMULATIVE_USDC: z.string().regex(DECIMAL).default("1"),
  X402_MAX_CUMULATIVE_WINDOW: z.string().regex(DURATION).default("24h"),
  X402_SPEND_STORE_PATH: z.string().min(1).optional(),
});

export type Config = z.infer<typeof ConfigSchema>;

/** Reads and validates the gateway environment. Optional fields stay unset until deploy. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = ConfigSchema.safeParse({
    ...env,
    // Accept the old env name so existing deployments keep their setting.
    DEMO_TOKENS_PER_SECOND: env.DEMO_TOKENS_PER_SECOND ?? env.DEMO_WORDS_PER_SECOND,
  });
  if (!parsed.success) {
    const lines = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid gateway config:\n${lines.join("\n")}`);
  }
  return parsed.data;
}
