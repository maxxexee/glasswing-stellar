import { useCallback, useEffect, useState } from "react";

import { api } from "./api/client.js";
import type { ChannelSummary, DemoInfo, Health } from "./api/types.js";
import { messageOf } from "./lib/errors.js";

/** Health is fetched once per mount, and again on demand. */
export function useHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    api
      .health()
      .then((next) => {
        setHealth(next);
        setError(null);
      })
      .catch((cause: unknown) => {
        setHealth(null);
        setError(messageOf(cause));
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { health, error, reload };
}

/** The channel list reloads when the viewed route changes or the user refreshes. */
export function useChannels(dependency: string) {
  const [channels, setChannels] = useState<ChannelSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    setLoading(true);
    api
      .channels()
      .then((next) => {
        setChannels(next.channels);
        setError(null);
      })
      .catch((cause: unknown) => {
        setChannels([]);
        setError(messageOf(cause));
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    reload();
  }, [reload, dependency]);

  return { channels, loading, error, reload };
}

/** Terminal configuration: presets, price, budget, and the honest demo mode flags. */
export function useDemoInfo() {
  const [info, setInfo] = useState<DemoInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    api
      .demo()
      .then((next) => {
        setInfo(next);
        setError(null);
      })
      .catch((cause: unknown) => {
        setInfo(null);
        setError(messageOf(cause));
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { info, error, reload };
}
