import type { DemoInfo } from "../api/types.js";

/** States what is real and what is simulated in the demo, before any receipt appears. */
export function ModeBanner({ info }: { info: DemoInfo }) {
  return (
    <div className="demo-banner">
      <div className="demo-banner-modes">
        <span className="tag">scripted tokens</span>
        <span className="tag warn">simulated close</span>
        <span className="hint">
          {info.budgetUsdc} USDC budget · {info.pricePerTokenUsdc} USDC per token
        </span>
      </div>
      <p className="hint">{info.mode.note}</p>
    </div>
  );
}
