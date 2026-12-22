import { useEffect, useState } from "react";

/** Hash routes keep the dashboard a static app, so no server rewrites are needed. */

export type Route =
  | { name: "channels" }
  | { name: "channel"; address: string }
  | { name: "terminal" }
  | { name: "paywall" }
  | { name: "chat" };

export function parseRoute(hash: string): Route {
  const path = hash.replace(/^#\/?/, "").replace(/\/$/, "");
  if (path === "terminal" || path === "demo") return { name: "terminal" };
  if (path === "paywall" || path === "pay" || path === "items") return { name: "paywall" };
  if (path === "chat" || path === "assistant" || path === "merchants") return { name: "chat" };
  if (path.startsWith("channel/")) {
    return { name: "channel", address: decodeURIComponent(path.slice("channel/".length)) };
  }
  return { name: "channels" };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return route;
}
