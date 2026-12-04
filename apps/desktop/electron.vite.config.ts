import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  main: {
    build: { sourcemap: true },
  },
  preload: {
    build: { sourcemap: true },
  },
  renderer: {
    plugins: [react()],
    server: {
      proxy: {
        "/api": "http://127.0.0.1:8787",
      },
    },
    build: { sourcemap: true },
  },
});
