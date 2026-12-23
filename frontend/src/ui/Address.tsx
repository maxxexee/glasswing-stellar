import { useEffect, useRef, useState } from "react";

import { shortAddress } from "../lib/format.js";

type AddressProps = {
  value: string;
  href?: string | null;
  head?: number;
  tail?: number;
};

type CopyState = "idle" | "copied" | "failed";

/** Copies text with the Clipboard API and falls back to a temporary textarea. */
export async function writeClipboard(value: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return;
    }
  } catch {
    // Fall back to a temporary textarea when the Clipboard API is blocked.
  }
  const area = document.createElement("textarea");
  area.value = value;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("Copy failed");
}

/** A truncated Stellar address with copy, and an explorer link when known. */
export function Address({ value, href, head, tail }: AddressProps) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const timer = useRef<number | null>(null);

  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  async function copy() {
    try {
      await writeClipboard(value);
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
    <span className="address">
      <code title={value}>{shortAddress(value, head, tail)}</code>
      <button
        type="button"
        className="link"
        onClick={() => void copy()}
        aria-label={copyState === "copied" ? "Address copied" : "Copy address"}
      >
        <span role="status">{copyLabel}</span>
      </button>
      {href ? (
        <a className="link" href={href} target="_blank" rel="noreferrer">
          explorer
        </a>
      ) : null}
    </span>
  );
}
