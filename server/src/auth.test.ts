import type { Server } from "node:http";

import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import type { AuthChallenge, AuthSession } from "./auth.js";

type Harness = { server: Server; base: string };

async function startHarness(): Promise<Harness> {
  const config = loadConfig({
    DEMO_TOKEN_INTERVAL_MS: "0",
    DEMO_BUDGET_USDC: "0.02",
    PRICE_PER_TOKEN_USDC: "0.0001",
    X402_MAX_CUMULATIVE_USDC: "1",
  });
  const app = createApp({ config });
  const server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("server has no port");
  return { server, base: `http://127.0.0.1:${address.port}` };
}

async function postJson<T>(url: string, body: unknown, token?: string): Promise<{ status: number; body: T }> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json().catch(() => null)) as T };
}

async function challengeFor(base: string, address: string): Promise<AuthChallenge> {
  const result = await postJson<{ challenge: AuthChallenge }>(`${base}/api/auth/challenge`, { address });
  expect(result.status).toBe(200);
  return result.body.challenge;
}

describe("wallet sign-in over HTTP", () => {
  let harness: Harness;

  beforeAll(async () => {
    harness = await startHarness();
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      harness.server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("creates a signed session and binds the wallet policy to the address", async () => {
    const wallet = Keypair.random();
    const challenge = await challengeFor(harness.base, wallet.publicKey());
    expect(challenge.message).toContain(wallet.publicKey());
    expect(challenge.message).toContain(challenge.nonce);

    const signature = wallet.sign(Buffer.from(challenge.message, "utf8")).toString("base64");
    const verified = await postJson<{ session: AuthSession }>(`${harness.base}/api/auth/verify`, {
      address: wallet.publicKey(),
      nonce: challenge.nonce,
      signature,
      walletName: "Test Wallet",
    });
    expect(verified.status).toBe(200);
    expect(verified.body.session.address).toBe(wallet.publicKey());
    expect(verified.body.session.walletName).toBe("Test Wallet");
    expect(verified.body.session.policy.owner).toBe(wallet.publicKey());

    const sessionResponse = await fetch(`${harness.base}/api/auth/session`, {
      headers: { Authorization: `Bearer ${verified.body.session.token}` },
    });
    expect(sessionResponse.status).toBe(200);
    const sessionBody = (await sessionResponse.json()) as { session: AuthSession };
    expect(sessionBody.session.policy.owner).toBe(wallet.publicKey());

    const walletResponse = await fetch(`${harness.base}/api/x402/wallet`, {
      headers: { Authorization: `Bearer ${verified.body.session.token}` },
    });
    expect(walletResponse.status).toBe(200);
    const walletBody = (await walletResponse.json()) as {
      policy: { owner?: string };
      identity?: { address: string };
    };
    expect(walletBody.policy.owner).toBe(wallet.publicKey());
    expect(walletBody.identity?.address).toBe(wallet.publicKey());
  });

  it("rejects a reused nonce and a bad signature", async () => {
    const wallet = Keypair.random();
    const challenge = await challengeFor(harness.base, wallet.publicKey());
    const wrong = Keypair.random().sign(Buffer.from(challenge.message, "utf8")).toString("base64");
    const bad = await postJson<{ code: string }>(`${harness.base}/api/auth/verify`, {
      address: wallet.publicKey(),
      nonce: challenge.nonce,
      signature: wrong,
    });
    expect(bad.status).toBe(401);
    expect(bad.body.code).toBe("signature_invalid");

    const good = wallet.sign(Buffer.from(challenge.message, "utf8")).toString("hex");
    const first = await postJson<{ session: AuthSession }>(`${harness.base}/api/auth/verify`, {
      address: wallet.publicKey(),
      nonce: challenge.nonce,
      signature: good,
    });
    expect(first.status).toBe(200);

    const replay = await postJson<{ code: string }>(`${harness.base}/api/auth/verify`, {
      address: wallet.publicKey(),
      nonce: challenge.nonce,
      signature: good,
    });
    expect(replay.status).toBe(400);
    expect(replay.body.code).toBe("challenge_not_found");
  });

  it("rejects a malformed address and an unauthenticated session request", async () => {
    const invalid = await postJson<{ code: string }>(`${harness.base}/api/auth/challenge`, {
      address: "not-an-address",
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("invalid_address");

    const session = await fetch(`${harness.base}/api/auth/session`);
    expect(session.status).toBe(401);
  });

  it("logs out the session", async () => {
    const wallet = Keypair.random();
    const challenge = await challengeFor(harness.base, wallet.publicKey());
    const signature = wallet.sign(Buffer.from(challenge.message, "utf8")).toString("base64");
    const verified = await postJson<{ session: AuthSession }>(`${harness.base}/api/auth/verify`, {
      address: wallet.publicKey(),
      nonce: challenge.nonce,
      signature,
    });
    const token = verified.body.session.token;
    const logout = await fetch(`${harness.base}/api/auth/logout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(logout.status).toBe(204);
    const after = await fetch(`${harness.base}/api/auth/session`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(after.status).toBe(401);
  });
});
