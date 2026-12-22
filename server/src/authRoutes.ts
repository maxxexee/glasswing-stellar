import type { Express, Request, Response } from "express";

import { AuthError, parseBearer, type AuthService } from "./auth.js";
import { sendError } from "./routes.js";

function sendAuthError(res: Response, error: AuthError): void {
  sendError(res, error.status, error.code, error.message);
}

export function registerAuthRoutes(app: Express, auth: AuthService): void {
  app.post("/api/auth/challenge", (req: Request, res: Response) => {
    const body = req.body as { address?: unknown } | undefined;
    try {
      const challenge = auth.issueChallenge(body?.address);
      res.json({ challenge });
    } catch (error) {
      if (error instanceof AuthError) {
        sendAuthError(res, error);
        return;
      }
      throw error;
    }
  });

  app.post("/api/auth/verify", (req: Request, res: Response) => {
    const body = req.body as
      | { address?: unknown; nonce?: unknown; signature?: unknown; walletName?: unknown }
      | undefined;
    try {
      const session = auth.verify({
        address: body?.address,
        nonce: body?.nonce,
        signature: body?.signature,
        walletName: body?.walletName,
      });
      res.json({ session });
    } catch (error) {
      if (error instanceof AuthError) {
        sendAuthError(res, error);
        return;
      }
      throw error;
    }
  });

  app.get("/api/auth/session", (req: Request, res: Response) => {
    const token = parseBearer(req.header("authorization"));
    const session = token ? auth.sessionFromToken(token) : null;
    if (!session) {
      sendError(res, 401, "not_authenticated", "Sign in with a wallet first.");
      return;
    }
    res.json({ session });
  });

  app.post("/api/auth/logout", (req: Request, res: Response) => {
    const token = parseBearer(req.header("authorization"));
    if (token) auth.logout(token);
    res.status(204).end();
  });
}
