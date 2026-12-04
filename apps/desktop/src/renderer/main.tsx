import React from "react";
import { createRoot } from "react-dom/client";
import { App } from "@aa/ui";

declare global {
  interface Window {
    aa?: {
      config: () => Promise<{ apiUrl: string; token: string }>;
      openExternal: (url: string) => Promise<boolean>;
    };
  }
}

async function boot(): Promise<void> {
  if (window.aa) {
    const config = await window.aa.config();
    window.__AA_API_URL__ = config.apiUrl;
    window.__AA_AUTH_TOKEN__ = config.token;
  } else if (navigator.userAgent.includes("Electron")) {
    throw new Error("Desktop preload bridge is unavailable; the API URL could not be configured.");
  }
  createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void boot();
