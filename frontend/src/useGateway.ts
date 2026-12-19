import { useCallback, useEffect, useState } from "react";

import { api } from "./api/client.js";
import type { Health, VaultSummary } from "./api/types.js";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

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

/** The vault list reloads when the viewed route changes or the user refreshes. */
export function useVaults(dependency: string) {
  const [vaults, setVaults] = useState<VaultSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    setLoading(true);
    api
      .vaults()
      .then((next) => {
        setVaults(next.vaults);
        setError(null);
      })
      .catch((cause: unknown) => {
        setVaults([]);
        setError(messageOf(cause));
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    reload();
  }, [reload, dependency]);

  return { vaults, loading, error, reload };
}
