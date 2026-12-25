import type { BillingMode, DemoInfo } from "../api/types.js";

/** States what is real and what is simulated, before any receipt appears. */
export function ModeBanner({ info, billingMode }: { info: DemoInfo; billingMode: BillingMode }) {
  const onchain = info.mode.settlement === "onchain";
  const terms =
    billingMode === "second"
      ? `${info.pricePerSecondUsdc} USDC per second` +
        (info.mode.tokens === "scripted"
          ? ` · ${info.tokensPerSecond} scripted tokens per second`
          : " · billed per elapsed second")
      : `${info.pricePerTokenUsdc} USDC per token`;
  return (
    <div className="demo-banner">
      <div className="demo-banner-modes">
        <span className="tag">{info.mode.tokens === "model" ? "live model" : "scripted answer"}</span>
        <span className={`tag ${onchain ? "ok" : "warn"}`}>
          {onchain ? "on-chain settle" : "simulated close"}
        </span>
        <span className="tag">{billingMode === "second" ? "per second" : "per token"}</span>
        <span className="hint">
          {info.budgetUsdc} USDC budget · {terms}
        </span>
      </div>
      <p className="hint">{info.mode.note}</p>
    </div>
  );
}
