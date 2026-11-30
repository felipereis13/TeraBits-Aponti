import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const repository = fileURLToPath(new URL("../../", import.meta.url));
  const { API_PORT } = loadEnv(mode, repository, "API_PORT");
  const apiPort = Number(API_PORT || 3000);
  if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) {
    throw new Error("API_PORT precisa ser uma porta válida.");
  }

  const proxy = {
    "^/api(?:/|$)": {
      target: `http://127.0.0.1:${apiPort}`,
      rewrite: (path: string) => path.replace(/^\/api(?=\/|$)/, "") || "/",
    },
  };

  return {
    plugins: [react(), tailwindcss()],
    envPrefix: [],
    server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy },
    preview: { host: "127.0.0.1", port: 4173, strictPort: true, proxy },
  };
});
