import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client.js";
import type { StreamRow, VaultView } from "../api/types.js";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Loads the vault and its latest stream rows together, so the page reads one snapshot. */
export function useStream(address: string) {
  const [view, setView] = useState<VaultView | null>(null);
  const [streams, setStreams] = useState<StreamRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    setLoading(true);
    Promise.all([api.vault(address), api.streams(address)])
      .then(([nextView, nextStreams]) => {
        setView(nextView);
        setStreams(nextStreams.streams);
        setError(null);
      })
      .catch((cause: unknown) => setError(messageOf(cause)))
      .finally(() => setLoading(false));
  }, [address]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { view, streams, error, loading, reload };
}
