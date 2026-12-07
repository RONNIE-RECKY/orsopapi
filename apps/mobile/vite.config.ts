import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the API runs on :8787; proxy it so the app can use same-origin URLs.
const api = process.env.ORSO_API ?? "http://localhost:8787";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    proxy: {
      "/api/stream": { target: api.replace(/^http/, "ws"), ws: true },
      "/api": { target: api, changeOrigin: true },
    },
  },
  build: { target: "es2022", sourcemap: true },
});
