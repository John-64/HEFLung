import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Le porte si leggono da config.env, nella cartella del progetto: in sviluppo le chiamate /api
// vengono inoltrate al backend dell'ospedale. Le variabili del terminale hanno la precedenza.
function loadConfig(): Record<string, string> {
  try {
    const text = readFileSync(new URL("../config.env", import.meta.url), "utf-8");
    const entries = text
      .split("\n")
      .map((line) => line.split("#")[0].trim())
      .filter((line) => line.includes("="))
      .map((line) => [line.slice(0, line.indexOf("=")).trim(), line.slice(line.indexOf("=") + 1).trim()])
      .filter(([, value]) => value !== "");
    return Object.fromEntries(entries);
  } catch {
    return {};
  }
}

const config = loadConfig();
const setting = (key: string, fallback: string) => process.env[key] || config[key] || fallback;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { chunkSizeWarningLimit: 1000 },
  server: {
    port: Number(setting("HEFLUNG_WEB_DEV_PORT", "5173")),
    strictPort: true, // la porta è scelta da run.sh, che la comunica anche all'ospedale
    proxy: { "/api": `http://127.0.0.1:${setting("HEFLUNG_HOSPITAL_PORT", "8008")}` },
  },
});
