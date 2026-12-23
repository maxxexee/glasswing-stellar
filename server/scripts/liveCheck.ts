/** End-to-end check against a running gateway. Run with: npm run check:live */

import { Resolver } from "node:dns/promises";
import { existsSync, readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Keypair } from "@stellar/stellar-sdk";

import { openIntentFor, signOpenIntent } from "../src/x402/protocol.js";
import {
  PAYMENT_REQUIRED_HEADER,
  PAYMENT_RESPONSE_HEADER,
  PAYMENT_SIGNATURE_HEADER,
  X402_VERSION,
  type PaymentPayload,
  type PaymentRequired,
} from "../src/x402/types.js";
import type { Network, SessionReceipt } from "../src/types.js";

type Health = { ok: boolean; network: Network; configured: { channel: boolean; mpp: boolean } };
type DemoInfoShape = {
  mode: { tokens: string };
  prompt: { enabled: boolean };
  proof: { channelExplorerUrl: string | null };
};
type StreamResult = { status: number; sessionId: string | null; tokens: number; receipt: SessionReceipt | null };
type TxRef = { label: string; hash: string };
type StreamEventShape = { type: string; sessionId?: string; message?: string; receipt?: SessionReceipt };

class LiveCheckError extends Error {}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new LiveCheckError(message);
}

function out(line: string): void {
  process.stdout.write(`${line}\n`);
}
function loadEnvFile(path: string): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const equals = trimmed.indexOf("=");
    if (equals <= 0) continue;
    const key = trimmed.slice(0, equals).trim();
    const value = trimmed.slice(equals + 1).trim().replace(/^["']|["']$/g, "");
    if (process.env[key] === undefined && value !== "") process.env[key] = value;
  }
}
function argValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] ?? null : null;
}

function decodeHeader<T>(value: string | null): T {
  assert(value, "Missing x402 header.");
  return JSON.parse(Buffer.from(value, "base64").toString("utf8")) as T;
}

function openPaymentHeader(required: PaymentRequired, secret: string, wallet: string): string {
  const requirement = required.accepts[0];
  assert(requirement, "Quote has no accepted requirement.");
  const signature = signOpenIntent(secret, openIntentFor(requirement, required.resource.url));
  const payload: PaymentPayload = {
    x402Version: X402_VERSION,
    resource: required.resource,
    accepted: requirement,
    payload: {
      type: "stellar-channel-open",
      wallet,
      nonce: String(requirement.extra.paymentId),
      signature,
    },
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
}

async function readStream(
  base: string,
  url: string,
  headers: Record<string, string> = {},
): Promise<StreamResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90_000);
  let heartbeatTimer: NodeJS.Timeout | null = null;
  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    if (response.status !== 200) {
      const body = await response.text().catch(() => "");
      throw new LiveCheckError(`Stream returned HTTP ${response.status}: ${body.slice(0, 200)}`);
    }
    const reader = response.body?.getReader();
    assert(reader, "Stream has no body.");
    const decoder = new TextDecoder();
    const state: StreamResult = { status: response.status, sessionId: null, tokens: 0, receipt: null };
    let buffer = "";
    const heartbeat = (): void => {
      if (state.sessionId === null) return;
      void fetch(`${base}/api/sessions/${encodeURIComponent(state.sessionId)}/heartbeat`, {
        method: "POST",
      }).catch(() => {});
    };
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          if (!block.startsWith("data: ")) continue;
          const event = JSON.parse(block.slice(6)) as StreamEventShape;
          if (event.type === "error") {
            throw new LiveCheckError(`Stream error: ${event.message ?? "unknown"}`);
          }
          if (event.type === "challenge" && typeof event.sessionId === "string") {
            state.sessionId = event.sessionId;
            heartbeat();
            heartbeatTimer = setInterval(heartbeat, 300);
          }
          if (event.type === "token" || event.type === "tick") state.tokens += 1;
          if (event.type === "receipt" && event.receipt) state.receipt = event.receipt;
        }
      }
    } finally {
      if (heartbeatTimer) clearInterval(heartbeatTimer);
      reader.releaseLock();
    }
    return state;
  } finally {
    clearTimeout(timeout);
  }
}

async function publicAddress(hostname: string): Promise<string> {
  const resolver = new Resolver({ timeout: 3_000, tries: 1 });
  resolver.setServers(["1.1.1.1", "8.8.8.8"]);
  const [address] = await resolver.resolve4(hostname);
  assert(address, `Could not resolve ${hostname}.`);
  return address;
}

function httpsJson(parsed: URL, address: string): Promise<{ status: number; body: unknown }> {
  const lookup = (
    _hostname: string,
    options: { all?: boolean } | number,
    callback: (...args: unknown[]) => void,
  ): void => {
    if (typeof options === "object" && options.all) callback(null, [{ address, family: 4 }]);
    else callback(null, address, 4);
  };
  return new Promise((resolvePromise, reject) => {
    const req = httpsRequest(
      {
        hostname: parsed.hostname,
        path: `${parsed.pathname}${parsed.search}`,
        servername: parsed.hostname,
        lookup: lookup as never,
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          text += chunk;
        });
        response.on("end", () => {
          try {
            const body: unknown = JSON.parse(text);
            resolvePromise({ status: response.statusCode ?? 0, body });
          } catch {
            reject(new Error("Horizon returned invalid JSON."));
          }
        });
      },
    );
    req.setTimeout(15_000, () => req.destroy(new Error("Horizon request timed out.")));
    req.on("error", reject);
    req.end();
  });
}

/** Reads Horizon through public DNS, so a broken local resolver still works. */
async function fetchHorizonJson(url: string): Promise<{ status: number; body: unknown }> {
  const parsed = new URL(url);
  assert(parsed.protocol === "https:", "Horizon URL must use https.");
  return httpsJson(parsed, await publicAddress(parsed.hostname));
}

function requireOnchain(
  receipt: SessionReceipt | { settlement: { mode: string; txHash: string | null } },
  label: string,
): string {
  assert(
    receipt.settlement.mode === "onchain",
    `${label}: settlement is ${receipt.settlement.mode}, expected onchain.`,
  );
  assert(receipt.settlement.txHash, `${label}: missing transaction hash.`);
  return receipt.settlement.txHash;
}

async function runX402Checks(
  base: string,
  secret: string,
  wallet: string,
  txs: TxRef[],
): Promise<void> {
  const quoteResponse = await fetch(`${base}/api/x402/stream?presetId=pricing&billingMode=token`);
  assert(quoteResponse.status === 402, `x402 quote returned HTTP ${quoteResponse.status}, expected 402.`);
  const required = decodeHeader<PaymentRequired>(quoteResponse.headers.get(PAYMENT_REQUIRED_HEADER));
  assert(required.x402Version === X402_VERSION, "x402 quote has the wrong version.");
  assert(required.accepts.length > 0, "x402 quote has no accepted terms.");
  assert(required.accepts[0]?.scheme === "glasswing-channel", "x402 quote has the wrong scheme.");
  out(`  ok x402 quote: ${required.accepts[0]?.amount} units for ${required.resource.url}`);

  const paymentHeader = openPaymentHeader(required, secret, wallet);
  const signed = await readStream(
    base,
    `${base}/api/x402/stream?presetId=pricing&billingMode=token&heartbeat=1`,
    { [PAYMENT_SIGNATURE_HEADER]: paymentHeader },
  );
  assert(signed.receipt, "Signed x402 stream returned no receipt.");
  assert(signed.tokens > 0, "Signed x402 stream delivered no tokens.");
  txs.push({ label: "signed x402 stream", hash: requireOnchain(signed.receipt, "signed x402 stream") });
  out(`  ok signed proof: ${signed.tokens} tokens, ${signed.receipt.committedUsdc} USDC`);

  const replay = await fetch(`${base}/api/x402/stream?presetId=pricing&billingMode=token`, {
    headers: { [PAYMENT_SIGNATURE_HEADER]: paymentHeader },
  });
  const replayBody = (await replay.json().catch(() => null)) as { code?: string } | null;
  assert(replay.status === 400, `Replay returned HTTP ${replay.status}, expected 400.`);
  assert(
    replayBody?.code === "challenge_invalid" || replayBody?.code === "payment_proof_invalid",
    `Replay error code was ${replayBody?.code ?? "missing"}.`,
  );
  out(`  ok replay rejected: ${replay.status} ${replayBody.code}`);
}

async function confirmOnchain(txs: TxRef[], horizon: string): Promise<void> {
  for (const tx of txs) {
    const response = await fetchHorizonJson(`${horizon}/transactions/${tx.hash}`);
    assert(response.status === 200, `Horizon returned HTTP ${response.status} for ${tx.label}.`);
    const body = response.body as { successful?: boolean; hash?: string };
    assert(body.successful === true, `Horizon did not confirm ${tx.label} (${tx.hash}).`);
    assert(body.hash === tx.hash, `Horizon hash mismatch for ${tx.label}.`);
    out(`  ok horizon ${tx.label}: ${tx.hash.slice(0, 12)}...`);
  }
}

async function runDemoChecks(base: string, txs: TxRef[]): Promise<Health> {
  out(`Live check: ${base}`);
  const healthResponse = await fetch(`${base}/api/health`);
  assert(healthResponse.status === 200, `Health returned HTTP ${healthResponse.status}.`);
  const health = (await healthResponse.json()) as Health;
  assert(health.ok === true, "Health is not ok.");
  assert(health.configured.channel && health.configured.mpp, "Health reports unconfigured channel or mpp.");
  out(`  ok health: ${health.network}`);

  const infoResponse = await fetch(`${base}/api/demo`);
  assert(infoResponse.status === 200, `Demo info returned HTTP ${infoResponse.status}.`);
  const info = (await infoResponse.json()) as DemoInfoShape;
  assert(info.mode.tokens === "model", "Live model is not configured on the gateway.");
  assert(info.prompt.enabled, "Custom live prompts are not enabled on the gateway.");
  assert(info.proof.channelExplorerUrl !== null, "Channel explorer URL is missing.");
  out("  ok live model and custom prompt enabled");

  const stream = await readStream(
    base,
    `${base}/api/demo/stream?presetId=explain&billingMode=token&heartbeat=1`,
  );
  assert(stream.receipt, "Demo stream returned no receipt.");
  assert(stream.tokens > 0, "Demo stream delivered no tokens.");
  assert(stream.receipt.tokensDelivered === stream.tokens, "Receipt token count does not match.");
  txs.push({ label: "demo stream", hash: requireOnchain(stream.receipt, "demo stream") });
  out(`  ok stream: ${stream.tokens} tokens, ${stream.receipt.committedUsdc} USDC, ${stream.receipt.outcome}`);

  const customPrompt = "Explain Stellar payment channels in one short sentence.";
  const live = await readStream(
    base,
    `${base}/api/demo/stream?presetId=custom&billingMode=token&heartbeat=1` +
      `&prompt=${encodeURIComponent(customPrompt)}`,
  );
  assert(live.receipt, "Custom prompt stream returned no receipt.");
  assert(live.tokens > 0, "Custom prompt stream delivered no tokens.");
  assert(
    live.receipt.tokensDelivered === live.tokens,
    "Custom prompt receipt token count does not match.",
  );
  txs.push({
    label: "custom live prompt stream",
    hash: requireOnchain(live.receipt, "custom live prompt stream"),
  });
  out(
    `  ok custom prompt: ${live.tokens} tokens, ${live.receipt.committedUsdc} USDC, ` +
      `${live.receipt.outcome}`,
  );

  const itemPath = `${base}/api/x402/item?itemId=mpp-flow`;
  const quoteResponse = await fetch(itemPath);
  assert(quoteResponse.status === 402, `x402 item quote returned HTTP ${quoteResponse.status}.`);
  const quote = decodeHeader<PaymentRequired>(quoteResponse.headers.get(PAYMENT_REQUIRED_HEADER));
  const paymentId = quote.accepts[0]?.extra.paymentId;
  assert(typeof paymentId === "string", "x402 item quote has no paymentId.");
  const proofResponse = await fetch(`${base}/api/demo/item-proof`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemId: "mpp-flow", paymentId }),
  });
  assert(proofResponse.status === 200, `Item proof returned HTTP ${proofResponse.status}.`);
  const proof = (await proofResponse.json()) as { paymentSignature?: unknown };
  assert(typeof proof.paymentSignature === "string", "Item proof returned no paymentSignature.");
  const paidResponse = await fetch(itemPath, {
    headers: { [PAYMENT_SIGNATURE_HEADER]: proof.paymentSignature },
  });
  assert(paidResponse.status === 200, `x402 item returned HTTP ${paidResponse.status}.`);
  const settlement = decodeHeader<{
    success?: boolean;
    receipt?: { priceUsdc: string; settlement: { mode: string; txHash: string | null } };
  }>(paidResponse.headers.get(PAYMENT_RESPONSE_HEADER));
  assert(settlement?.success === true && settlement.receipt, "x402 item returned no receipt.");
  txs.push({ label: "x402 item", hash: requireOnchain(settlement.receipt, "x402 item") });
  out(`  ok x402 item: ${settlement.receipt.priceUsdc} USDC`);
  return health;
}

async function main(): Promise<void> {
  const here = dirname(fileURLToPath(import.meta.url));
  loadEnvFile(resolve(here, "../.env"));
  const configuredBase = argValue("--base") ?? process.env.LIVE_CHECK_BASE;
  const base = (configuredBase ?? "https://glasswing-stellar-api.brimble.app").replace(/\/+$/, "");
  const secret = process.env.DEMO_COMMITMENT_SECRET;
  assert(secret, "DEMO_COMMITMENT_SECRET is required (server/.env or environment).");
  const wallet = Keypair.fromSecret(secret).publicKey();
  const txs: TxRef[] = [];
  const health = await runDemoChecks(base, txs);
  await runX402Checks(base, secret, wallet, txs);
  const defaultHorizon =
    health.network === "mainnet"
      ? "https://horizon.stellar.org"
      : "https://horizon-testnet.stellar.org";
  const horizon = argValue("--horizon") ?? process.env.HORIZON_URL ?? defaultHorizon;
  assert(health.network !== "local", "Horizon confirmation needs testnet or mainnet.");
  await confirmOnchain(txs, horizon);
  out(`Live check passed: ${txs.length} on-chain transactions confirmed.`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Live check failed: ${message}\n`);
  process.exitCode = 1;
});
