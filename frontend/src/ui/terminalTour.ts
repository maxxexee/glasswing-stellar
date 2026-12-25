import type { TourStep } from "./GuidedTour.js";

/** Interactive guided tour for the streaming terminal. */
export const TERMINAL_TOUR: TourStep[] = [
  {
    target: "[data-tour='mode']",
    title: "Choose how to pay",
    body:
      "Per token bills each output token. Per second bills each second of the answer. " +
      "Click a mode to switch. The price updates beside it.",
    advanceOnClick: "[data-tour='mode'] .mode-option",
  },
  {
    target: "[data-tour='prompt']",
    title: "Ask the live model",
    body:
      "Type your own question. The model streams the answer, and each token adds one " +
      "signed payment proof. Leave it empty to run a reproducible preset below.",
  },
  {
    target: "[data-tour='presets']",
    title: "Or pick a reproducible test",
    body:
      "Short presets finish on their own. Long answer runs past the 0.02 USDC budget, " +
      "so the cap stops it. Click any preset to select it.",
    advanceOnClick: ".preset-card",
  },
  {
    target: ["[data-tour='start']", "[data-tour='actions']"],
    title: "Start the paid stream",
    body:
      "Start stream opens the session: a 402 price request, then one signed payment proof " +
      "per token or second. The gateway checks each proof before it releases the next unit.",
    advanceOnClick: "[data-tour='start']",
  },
  {
    target: ".terminal-meter",
    title: "Watch the meter",
    body:
      "Each signed proof raises the amount owed and lowers the budget left. " +
      "The stream stops at the session budget even when the answer is longer.",
  },
  {
    target: ["[data-tour='actions']", ".terminal-receipt"],
    title: "Walk away any time",
    body:
      "While the stream runs, press Walk away to stop. You pay only for tokens or seconds " +
      "already received, and the unused budget stays in the vault. After a close, " +
      "New run starts again.",
    advanceOnClick: ".preset-actions .btn.danger",
  },
  {
    target: ".terminal-receipt",
    title: "Read the receipt at close",
    body:
      "The receipt shows units received, amount paid, budget left, and the latest proof. " +
      "At close, the latest proof is claimed on chain and the payout shows here. The trace " +
      "below lists the 402 request, proofs, and close.",
  },
  {
    target: ".terminal-limits",
    title: "Wallet limit and the vault",
    body:
      "The wallet limit is saved in the gateway and caps spend across runs. The vault is " +
      "the channel deposit held by the contract: at close the provider claims the latest " +
      "proof on chain.",
  },
];
