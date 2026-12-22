/** Wallet sign-in: single-use challenges, signed sessions, and owner-bound wallet policy. */

import { randomBytes } from "node:crypto";

import { Keypair, StrKey } from "@stellar/stellar-sdk";

import type { Network } from "./types.js";

const AUTH_DOMAIN = "glasswing.run";
const CHALLENGE_TTL_MS = 5 * 60_000;
const SESSION_TTL_MS = 24 * 60 * 60_000;
const MAX_CHALLENGES = 500;
const MAX_SESSIONS = 500;
const SIGNATURE_BYTES = 64;

export type AuthErrorCode =
  | "invalid_address"
  | "invalid_challenge"
  | "challenge_not_found"
  | "challenge_expired"
  | "signature_invalid"
  | "not_authenticated";

export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AuthError";
  }
}

export type WalletPolicy = {
  readonly owner: string;
  readonly sessionBudgetUsdc: string;
  readonly maxAmountPerPaymentUsdc: string | null;
  readonly rollingLimitUsdc: string;
  readonly windowMs: number;
  readonly allowedNetworks: readonly string[];
  readonly allowedAssets: readonly string[];
  readonly allowedPayees: readonly string[];
};

export type AuthChallenge = {
  readonly address: string;
  readonly nonce: string;
  readonly message: string;
  readonly network: Network;
  readonly expiresAt: string;
};

export type AuthSession = {
  readonly token: string;
  readonly address: string;
  readonly walletName: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly policy: WalletPolicy;
};

export type AuthServiceOptions = {
  readonly network: Network;
  readonly policy: Omit<WalletPolicy, "owner">;
  readonly now?: () => number;
  readonly newNonce?: () => string;
  readonly newToken?: () => string;
};

type StoredChallenge = {
  readonly address: string;
  readonly nonce: string;
  readonly message: string;
  readonly expiresAtMs: number;
};

type StoredSession = {
  readonly session: AuthSession;
  readonly expiresAtMs: number;
};

function challengeMessage(
  network: Network,
  address: string,
  nonce: string,
  issuedAt: string,
): string {
  return [
    "Glasswing sign-in",
    `Domain: ${AUTH_DOMAIN}`,
    `Network: ${network}`,
    `Address: ${address}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
  ].join("\n");
}

function decodeSignature(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{128}$/.test(trimmed)) return Buffer.from(trimmed, "hex");
  const base64 = trimmed.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return null;
  const decoded = Buffer.from(base64, "base64");
  return decoded.length === SIGNATURE_BYTES ? decoded : null;
}

/** Reads a bearer token from the Authorization header. */
export function parseBearer(header: string | undefined): string | null {
  const match = /^Bearer\s+(.+)$/i.exec(header?.trim() ?? "");
  return match?.[1]?.trim() || null;
}

export class AuthService {
  private readonly network: Network;
  private readonly basePolicy: Omit<WalletPolicy, "owner">;
  private readonly now: () => number;
  private readonly newNonce: () => string;
  private readonly newToken: () => string;
  private readonly challenges = new Map<string, StoredChallenge>();
  private readonly sessions = new Map<string, StoredSession>();

  constructor(options: AuthServiceOptions) {
    this.network = options.network;
    this.basePolicy = options.policy;
    this.now = options.now ?? (() => Date.now());
    this.newNonce = options.newNonce ?? (() => randomBytes(24).toString("base64url"));
    this.newToken = options.newToken ?? (() => randomBytes(32).toString("base64url"));
  }

  /** Creates a one-time sign-in message for a Stellar public key. */
  issueChallenge(addressInput: unknown): AuthChallenge {
    if (typeof addressInput !== "string" || !StrKey.isValidEd25519PublicKey(addressInput)) {
      throw new AuthError("invalid_address", "Use a valid Stellar public address.", 400);
    }
    this.prune();
    const now = this.now();
    const nonce = this.newNonce();
    const issuedAt = new Date(now).toISOString();
    const expiresAtMs = now + CHALLENGE_TTL_MS;
    const message = challengeMessage(this.network, addressInput, nonce, issuedAt);
    if (this.challenges.size >= MAX_CHALLENGES) {
      const oldest = this.challenges.keys().next().value;
      if (oldest !== undefined) this.challenges.delete(oldest);
    }
    this.challenges.set(nonce, {
      address: addressInput,
      nonce,
      message,
      expiresAtMs,
    });
    return {
      address: addressInput,
      nonce,
      message,
      network: this.network,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }

  /** Verifies the wallet signature over the challenge and starts a gateway session. */
  verify(input: {
    address: unknown;
    nonce: unknown;
    signature: unknown;
    walletName?: unknown;
  }): AuthSession {
    if (typeof input.address !== "string" || typeof input.nonce !== "string") {
      throw new AuthError("invalid_challenge", "Address and nonce are required.", 400);
    }
    if (typeof input.signature !== "string" || input.signature.trim() === "") {
      throw new AuthError("signature_invalid", "A wallet signature is required.", 400);
    }
    this.prune();
    const challenge = this.challenges.get(input.nonce);
    if (!challenge || challenge.address !== input.address) {
      throw new AuthError("challenge_not_found", "That sign-in challenge is unknown or already used.", 400);
    }
    const now = this.now();
    if (now > challenge.expiresAtMs) {
      this.challenges.delete(challenge.nonce);
      throw new AuthError("challenge_expired", "That sign-in challenge has expired. Try again.", 400);
    }
    const signature = decodeSignature(input.signature);
    if (!signature) {
      throw new AuthError("signature_invalid", "The wallet signature is malformed.", 401);
    }
    let valid = false;
    try {
      valid = Keypair.fromPublicKey(input.address).verify(
        Buffer.from(challenge.message, "utf8"),
        signature,
      );
    } catch {
      valid = false;
    }
    if (!valid) {
      throw new AuthError("signature_invalid", "The wallet signature does not match the challenge.", 401);
    }
    this.challenges.delete(challenge.nonce);
    const token = this.newToken();
    const expiresAtMs = now + SESSION_TTL_MS;
    const walletName =
      typeof input.walletName === "string" && input.walletName.trim() !== ""
        ? input.walletName.trim().slice(0, 40)
        : null;
    const session: AuthSession = {
      token,
      address: input.address,
      walletName,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      policy: { ...this.basePolicy, owner: input.address },
    };
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest !== undefined) this.sessions.delete(oldest);
    }
    this.sessions.set(token, { session, expiresAtMs });
    return session;
  }

  /** Returns the live session for a bearer token, or null when missing or expired. */
  sessionFromToken(token: string): AuthSession | null {
    const stored = this.sessions.get(token);
    if (!stored) return null;
    if (this.now() > stored.expiresAtMs) {
      this.sessions.delete(token);
      return null;
    }
    return stored.session;
  }

  logout(token: string): void {
    this.sessions.delete(token);
  }

  private prune(): void {
    const now = this.now();
    for (const [nonce, challenge] of this.challenges) {
      if (now > challenge.expiresAtMs) this.challenges.delete(nonce);
    }
    for (const [token, stored] of this.sessions) {
      if (now > stored.expiresAtMs) this.sessions.delete(token);
    }
  }
}
