import { handleApi } from "./mockGateway.js";

let installed = false;

export function installPreviewGateway(): void {
  if (installed) return;
  installed = true;
  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (raw.startsWith("/api/") || raw.includes("/api/")) {
      const url = new URL(raw, "http://preview.local");
      return handleApi(url, init);
    }
    return nativeFetch(input, init);
  };
}
