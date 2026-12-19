import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * The dashboard is served under /app. In development it proxies /api to the
 * local gateway so the browser sees one origin.
 */
export default defineConfig({
  base: "/app/",
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:4000", changeOrigin: true },
    },
  },
});
