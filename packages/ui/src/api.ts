import { PublicConfigSchema, type PublicConfig } from "@aa/shared";

declare global {
  interface Window {
    __AA_API_URL__?: string;
    __AA_AUTH_TOKEN__?: string;
  }
}

function base(): string {
  return typeof window !== "undefined" ? window.__AA_API_URL__ ?? "" : "";
}

function headers(): HeadersInit {
  const token = typeof window !== "undefined" ? window.__AA_AUTH_TOKEN__ : undefined;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${base()}${path}`, {
    ...init,
    headers: { ...headers(), ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${response.status} ${response.statusText}: ${body.slice(0, 400)}`);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("json")) return (await response.json()) as T;
  if (path.startsWith("/api/")) {
    // A missing API (or an SPA fallback returning index.html) must not be
    // mistaken for a successful response.
    throw new Error(`Expected JSON from ${path}, received ${contentType || "no content type"}`);
  }
  return (await response.text()) as T;
}

export function post<T>(path: string, body?: unknown): Promise<T> {
  return api<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export function put<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function patch<T>(path: string, body: unknown): Promise<T> {
  return api<T>(path, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function apiUrl(path: string): string {
  return `${base()}${path}`;
}

export async function loadPublicConfig(): Promise<PublicConfig | null> {
  try {
    return PublicConfigSchema.parse(await api<PublicConfig>("/api/config"));
  } catch {
    return null;
  }
}
