import { useCallback, useEffect, useReducer, useRef, type Dispatch } from "react";

import { api } from "../api/client.js";
import { openDemoStream } from "../api/stream.js";
import type { BillingMode } from "../api/types.js";
import { messageOf } from "../lib/errors.js";
import { INITIAL_TERMINAL_STATE, terminalReducer, type TerminalAction } from "./terminalState.js";

function useTerminalActions(dispatch: Dispatch<TerminalAction>) {
  const abortRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef<string | null>(null);

  const run = useCallback(
    async (presetId: string, billingMode: BillingMode, prompt?: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      sessionIdRef.current = null;
      dispatch({ type: "start", presetId });
      try {
        for await (const event of openDemoStream(presetId, billingMode, controller.signal, prompt)) {
          if (abortRef.current !== controller) return;
          if (event.type === "challenge") sessionIdRef.current = event.sessionId;
          dispatch({ type: "event", event });
        }
      } catch (cause: unknown) {
        if (abortRef.current === controller && !controller.signal.aborted) {
          dispatch({ type: "error", message: messageOf(cause) });
        }
      }
    },
    [dispatch],
  );

  const walkAway = useCallback(async () => {
    const controller = abortRef.current;
    const id = sessionIdRef.current;
    abortRef.current = null;
    controller?.abort();
    if (!id) {
      dispatch({ type: "reset" });
      return;
    }
    try {
      const { receipt } = await api.settleSession(id);
      if (sessionIdRef.current === id) dispatch({ type: "walked", receipt });
    } catch (cause: unknown) {
      if (sessionIdRef.current === id) {
        dispatch({ type: "error", message: messageOf(cause) });
      }
    }
  }, [dispatch]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    sessionIdRef.current = null;
    dispatch({ type: "reset" });
  }, [dispatch]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { run, walkAway, reset };
}

/** Drives one terminal session: consume SSE events, abort on walk away, settle, reset. */
export function useTerminal() {
  const [state, dispatch] = useReducer(terminalReducer, INITIAL_TERMINAL_STATE);
  const actions = useTerminalActions(dispatch);
  return { ...state, ...actions };
}
