# Application Assistant

Local-first desktop app that manages job applications end to end: CSV intake,
posting research, tailored LaTeX CV/cover letters, approval, browser filling that
**never submits**, and a dashboard for deadlines and progress.

## Run it

Node 22 and pnpm are required. This machine has them installed under
`~/.local/bin`.

```bash
# install
pnpm install

# browser UI for development (API :8787, Vite :5173)
pnpm dev

# full Electron desktop app
pnpm dev:desktop

# production build / AppImage
pnpm build
pnpm dist
```

Open http://127.0.0.1:5173 in development. In the desktop app the API runs inside
Electron with a per-launch bearer token.

## Configuration

Two files, with a strict split:

- **`.env`** (copy `.env.example`) — `LLM_PROVIDER`, API keys, `APP_THEME`.
  Loaded with `dotenv` from `@aa/shared`. Not committed.
- **`config/llm.yaml`** — the single source of truth for provider model IDs,
  per-task parameters, retries, guardrails, and prompt file references.

Workspace data lives in `data/` by default (override with `WORKSPACE_DIR`).
It is seeded from `config/templates/` on first run and gitignored.

## Workflow

1. Edit the CSV in **Open positions**. Saving reindexes applications.
2. Open an application → **Research posting** (fetch + extract requirements).
3. **Prepare** → generates CV and cover letter LaTeX, compiles PDFs, writes the
   application packet, and waits for review.
4. Edit `.tex` directly if needed, add feedback, then **Apply feedback** or
   **Approve**.
5. **Fill in browser** attaches to a headed Chrome profile you have already
   logged into, fills fields, and stops before submit. Multi-step applications
   move to their own lane for continuation.
6. You submit manually in the browser and can **Mark submitted** in the UI.

## Safety

- No submit-like MCP tool is exposed; targets matching submit patterns are
  blocked; the run ends before the final button.
- No credentials are stored or typed by the agent; use a pre-authenticated
  browser profile.
- API binds only to `127.0.0.1`; no telemetry, no auto-update.
- LaTeX is compiled in a temp directory without shell escape.

## Packages

```
apps/desktop   Electron shell (electron-vite)
apps/web       Vite dev frontend
packages/ui    React dashboard components
packages/server Fastify API, SSE, file watcher, MCP manager
packages/agent LangGraph graphs and prompts
packages/core  CSV, artifacts, LaTeX rendering and compilation
packages/shared Zod schemas, dotenv loader, LLM config loader
fixtures/mock-ats Local single-step and multi-step forms for fill testing
```

## Checks

```bash
pnpm -r run typecheck
pnpm -r run test
```
