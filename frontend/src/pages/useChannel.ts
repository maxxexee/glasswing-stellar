import { useCallback, useEffect, useState } from "react";

import { api } from "../api/client.js";
import type { ChannelView, StreamRow } from "../api/types.js";
import { messageOf } from "../lib/errors.js";

/** Loads one channel and its latest commitment rows together, so the page reads one snapshot. */
export function useChannel(address: string, refreshNonce = 0) {
  const [view, setView] = useState<ChannelView | null>(null);
  const [streams, setStreams] = useState<StreamRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    setLoading(true);
    Promise.all([api.channel(address), api.streams(address)])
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
  }, [reload, refreshNonce]);

  return { view, streams, error, loading, reload };
}
