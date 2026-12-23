import { useEffect, useRef, useState } from "react";

import { apiBase } from "../api/client.js";
import type { DemoInfo, SessionReceipt } from "../api/types.js";
import { explorerTxUrl, shortAddress } from "../lib/format.js";
import { Address, writeClipboard } from "./Address.js";

type CopyState = "idle" | "copied" | "failed";

/** Latest on-chain close from this session or the gateway state. */
function latestSettlement(info: DemoInfo, receipt: SessionReceipt | null) {
  const sessionHash = receipt?.settlement.txHash ?? null;
  if (sessionHash && receipt) {
    return {
      txHash: sessionHash,
      url: explorerTxUrl(receipt.network, sessionHash),
      label: `${receipt.committedUsdc} USDC this session`,
    };
  }
  const stored = info.proof.latestSettlement;
  if (!stored) return null;
  const kind = stored.billingMode === "item" ? "item" : `${stored.billingMode} stream`;
  return {
    txHash: stored.txHash,
    url: stored.explorerUrl,
    label: `${stored.amountUsdc} USDC ${kind}`,
  };
}

/** Live contract, latest settlement transaction, and a copyable agent 402 command. */
export function ProofStrip({ info, receipt }: { info: DemoInfo; receipt: SessionReceipt | null }) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const timer = useRef<number | null>(null);
  const latest = latestSettlement(info, receipt);
  const quoteUrl = `${apiBase() || window.location.origin}/api/x402/stream?presetId=explain`;

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copyQuote(): Promise<void> {
    try {
      await writeClipboard(`curl -i '${quoteUrl}'`);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopyState("idle"), 1800);
  }

  const copyLabel =
    copyState === "copied" ? "copied" : copyState === "failed" ? "copy failed" : "copy";
  return (
    <section className="proof-strip" aria-label="Live proof">
      <div className="proof-item">
        <span className="proof-label">Channel contract</span>
        <Address value={info.channelAddress} href={info.proof.channelExplorerUrl} head={10} tail={6} />
      </div>
      <div className="proof-item">
        <span className="proof-label">Latest settlement</span>
        {latest ? (
          <span className="proof-value">
            {latest.url ? (
              <a className="link" href={latest.url} target="_blank" rel="noreferrer">
                <code title={latest.txHash}>{shortAddress(latest.txHash, 8, 8)}</code>
              </a>
            ) : (
              <code title={latest.txHash}>{shortAddress(latest.txHash, 8, 8)}</code>
            )}
            <span className="hint"> {latest.label}</span>
          </span>
        ) : (
          <span className="hint">Run a stream to settle a transaction.</span>
        )}
      </div>
      <div className="proof-item">
        <span className="proof-label">Agent quote</span>
        <span className="proof-value proof-command">
          <code title={`curl -i '${quoteUrl}'`}>curl -i &apos;{quoteUrl}&apos;</code>
          <button type="button" className="link" onClick={() => void copyQuote()}>
            <span role="status">{copyLabel}</span>
          </button>
        </span>
      </div>
    </section>
  );
}
