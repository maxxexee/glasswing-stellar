import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.js";
import "./styles.css";
import "./components.css";
import "./channel.css";
import "./terminal.css";
import "./paywall.css";
import "./tour.css";
import "./responsive.css";

export function mountApp(options: { preview?: boolean } = {}): void {
  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root element");
  createRoot(root).render(
    <StrictMode>
      <App preview={options.preview ?? false} />
    </StrictMode>,
  );
}
