import React, { useCallback, useEffect, useMemo, useState } from "react";
import { DashboardPayloadSchema } from "@aa/shared";
import type {
  ApplicationDetail,
  ApplicationList,
  CsvResponse,
  DashboardPayload,
  PublicConfig,
  RunEvent,
} from "@aa/shared";
import { api, apiUrl, loadPublicConfig, patch, post, put } from "./api.js";
import { ProgressRing } from "./ProgressRing.js";

type View = "overview" | "applications" | "csv" | "settings" | "detail";

interface Route {
  view: View;
  id?: string;
}

const statusLabels: Record<string, string> = {
  new: "Not started",
  researching: "Researching",
  drafting: "Drafting",
  needs_review: "Needs review",
  changes_requested: "Changes requested",
  approved: "Approved",
  filling: "Filling",
  filled: "Filled",
  multi_step: "Multi-step",
  submitted: "Submitted",
  archived: "Archived",
};

const inProgress = new Set(["researching", "drafting", "needs_review", "changes_requested", "filling"]);

function fmt(value: string | null | undefined): string {
  if (!value) return "—";
  return value;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="page">
          <ErrorBox message={`The interface hit an error: ${this.state.error}`} />
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      );
    }
    return this.props.children;
  }
}

function ErrorBox({ message }: { message: string | null }) {
  if (!message) return null;
  return <div className="error-box">{message}</div>;
}

function useDashboard() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      const payload = DashboardPayloadSchema.parse(await api<DashboardPayload>("/api/dashboard"));
      setData(payload);
      setError(null);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, reload };
}

function Dashboard({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, error, reload } = useDashboard();
  if (!data) return <ErrorBox message={error ?? "Loading…"} />;
  const apps = data.applications;
  const ordered = [...apps].sort((a, b) => {
    if (a.deadline && b.deadline && a.deadline !== b.deadline) return a.deadline.localeCompare(b.deadline);
    if (a.deadline && !b.deadline) return -1;
    if (!a.deadline && b.deadline) return 1;
    return a.name.localeCompare(b.name);
  });
  const groups: Record<string, ApplicationList> = {};
  for (const app of apps) (groups[app.status] ??= []).push(app);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="muted">Everything local. The agent never submits an application.</p>
        </div>
        <button className="ghost" onClick={() => void reload()}>Refresh</button>
      </div>
      <ErrorBox message={error} />
      <div className="hero">
        <ProgressRing total={data.summary.total} ready={data.summary.ready} byStatus={data.summary.byStatus} />
        <div className="stat-grid">
          {[
            ["Total applications", data.summary.total],
            ["In progress", apps.filter((a) => inProgress.has(a.status)).length],
            ["Needs review", groups.needs_review?.length ?? 0],
            ["Approved", groups.approved?.length ?? 0],
            ["Filled", (groups.filled?.length ?? 0) + (groups.submitted?.length ?? 0)],
            ["Multi-step", groups.multi_step?.length ?? 0],
            ["Overdue", data.summary.overdue],
            ["Archived", groups.archived?.length ?? 0],
          ].map(([label, value]) => (
            <div className="stat" key={String(label)}>
              <span className="stat-value">{value as number}</span>
              <span className="stat-label">{label as string}</span>
            </div>
          ))}
        </div>
      </div>

      <section className="panel">
        <h2>By deadline</h2>
        <ApplicationTable apps={ordered} onOpen={onOpen} />
      </section>

      <div className="columns">
        <section className="panel">
          <h2>In progress</h2>
          {apps.filter((a) => inProgress.has(a.status)).length === 0 ? <p className="muted">Nothing in progress.</p> : (
            <ApplicationTable apps={apps.filter((a) => inProgress.has(a.status))} onOpen={onOpen} compact />
          )}
        </section>
        <section className="panel">
          <h2>Approved</h2>
          {(groups.approved?.length ?? 0) === 0 ? <p className="muted">No approved applications.</p> : (
            <ApplicationTable apps={groups.approved!} onOpen={onOpen} compact />
          )}
        </section>
        <section className="panel">
          <h2>Multi-step</h2>
          {(groups.multi_step?.length ?? 0) === 0 ? <p className="muted">No multi-step applications.</p> : (
            <ApplicationTable apps={groups.multi_step!} onOpen={onOpen} compact />
          )}
        </section>
      </div>
    </div>
  );
}

function ApplicationTable({ apps, onOpen, compact = false }: { apps: ApplicationList; onOpen: (id: string) => void; compact?: boolean }) {
  if (!apps.length) return <p className="muted">No applications.</p>;
  return (
    <table className={`table ${compact ? "compact" : ""}`}>
      <thead>
        <tr>
          <th>Name</th>
          {!compact && <th>Company</th>}
          <th>Deadline</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {apps.map((app) => (
          <tr key={app.id} onClick={() => onOpen(app.id)}>
            <td><strong>{app.name}</strong></td>
            {!compact && <td>{app.company || "—"}</td>}
            <td>{fmt(app.deadline)}</td>
            <td><span className={`badge status-${app.status}`}>{statusLabels[app.status] ?? app.status}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Applications({ onOpen }: { onOpen: (id: string) => void }) {
  const { data, error } = useDashboard();
  return (
    <div className="page">
      <div className="page-head"><div><h1>Applications</h1><p className="muted">Ordered by deadline.</p></div></div>
      <ErrorBox message={error} />
      <section className="panel">
        <ApplicationTable apps={data?.applications ?? []} onOpen={onOpen} />
      </section>
    </div>
  );
}

function RunLog({ runId }: { runId: string | null }) {
  const [events, setEvents] = useState<RunEvent[]>([]);
  useEffect(() => {
    setEvents([]);
    if (!runId) return;
    const source = new EventSource(`${apiUrl(`/api/runs/${runId}/events`)}?token=${encodeURIComponent(window.__AA_AUTH_TOKEN__ ?? "")}`);
    const handler = (event: MessageEvent<string>) => {
      try {
        setEvents((current) => [...current, JSON.parse(event.data) as RunEvent]);
      } catch {
        // ignore malformed events
      }
    };
    source.onmessage = handler;
    return () => source.close();
  }, [runId]);
  if (!runId) return null;
  return (
    <div className="run-log">
      {events.map((event, index) => (
        <div className={`log-line log-${event.type}`} key={index}>
          <span className="log-time">{event.timestamp.slice(11, 19)}</span>
          <span>{event.message}</span>
        </div>
      ))}
    </div>
  );
}

function LaTeXPanel({
  title,
  tex,
  pdf,
  artifact,
  appId,
  onSaved,
}: {
  title: string;
  tex: string;
  pdf: string | null;
  artifact: "cvTex" | "letterTex";
  appId: string;
  onSaved: () => void;
}) {
  const [value, setValue] = useState(tex);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => setValue(tex), [tex]);
  const compile = async () => {
    try {
      const kind = artifact === "cvTex" ? "cv" : "letter";
      const result = await post<{ ok: boolean; log: string }>(`/api/applications/${appId}/compile`, { artifact: kind });
      setMessage(result.ok ? "Compiled" : `LaTeX error: ${result.log.slice(-500)}`);
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };
  const save = async () => {
    try {
      await put(`/api/applications/${appId}/artifact`, { artifact, content: value });
      setMessage("Saved (approval invalidated)");
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <div className="editor-panel">
      <div className="editor-head">
        <h3>{title}</h3>
        <div className="row">
          <button className="ghost" onClick={() => void save()}>Save</button>
          <button className="ghost" onClick={() => void compile()}>Compile</button>
        </div>
      </div>
      <div className="editor-body">
        <textarea spellCheck={false} value={value} onChange={(event) => setValue(event.target.value)} />
        {pdf ? <iframe className="pdf" src={apiUrl(pdf)} title={`${title} preview`} /> : <div className="pdf empty">No PDF yet — compile to preview.</div>}
      </div>
      {message && <p className={message.startsWith("LaTeX error") ? "error-text" : "muted"}>{message}</p>}
    </div>
  );
}

function ApplicationDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const [detail, setDetail] = useState<ApplicationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState("overview");
  const [runId, setRunId] = useState<string | null>(null);
  const [feedbackText, setFeedbackText] = useState("");
  const [feedbackScope, setFeedbackScope] = useState("general");

  const reload = useCallback(async () => {
    try {
      setDetail(await api<ApplicationDetail>(`/api/applications/${id}`));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [id]);
  useEffect(() => { void reload(); }, [reload]);

  const act = async (action: string, body?: unknown) => {
    try {
      const result = await post<{ runId?: string }>(`/api/applications/${id}/${action}`, body);
      if (result?.runId) setRunId(result.runId);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const addFeedback = async () => {
    if (!feedbackText.trim()) return;
    await act("feedback", { scope: feedbackScope, text: feedbackText });
    setFeedbackText("");
  };

  const setStatus = async (status: string) => {
    try {
      await patch(`/api/applications/${id}/status`, { status });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!detail) return <div className="page"><ErrorBox message={error ?? "Loading…"} /><button onClick={onBack}>Back</button></div>;
  const meta = detail.meta;
  const tabs = ["overview", "guidelines", "cv", "letter", "form", "feedback", "activity"];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <button className="link" onClick={onBack}>← Applications</button>
          <h1>{meta.name}{meta.company ? ` — ${meta.company}` : ""}</h1>
          <p className="muted">
            <span className={`badge status-${meta.status}`}>{statusLabels[meta.status] ?? meta.status}</span>
            {" "}Deadline: {fmt(meta.deadline)} · Multi-step: {meta.multiStep ? "yes" : "no"} · Step {meta.currentStep}
          </p>
        </div>
      </div>
      <ErrorBox message={error} />
      {meta.lastError && <ErrorBox message={`Last run failed: ${meta.lastError}`} />}

      <div className="actions">
        <button onClick={() => void act("intake")}>Research posting</button>
        <button onClick={() => void act("prepare")}>Prepare</button>
        <button onClick={() => void act("approve")}>Approve</button>
        <button onClick={() => void act("revise")}>Apply feedback</button>
        <button onClick={() => void act("fill")}>Fill in browser</button>
        <button className="ghost" onClick={() => void setStatus("submitted")}>Mark submitted</button>
      </div>

      <div className="tabs">
        {tabs.map((name) => (
          <button key={name} className={tab === name ? "active" : ""} onClick={() => setTab(name)}>{name}</button>
        ))}
      </div>

      {tab === "overview" && (
        <section className="panel">
          <h2>Application packet</h2>
          <pre className="pre">{detail.application || "Not prepared yet."}</pre>
          <h3>Links</h3>
          <ul>{meta.links.map((link) => <li key={link}><a href={link} target="_blank" rel="noreferrer">{link}</a></li>)}</ul>
        </section>
      )}
      {tab === "guidelines" && (
        <section className="panel">
          <h2>Requirements & guidelines</h2>
          <pre className="pre">{detail.guidelines || "No guidelines extracted yet."}</pre>
          {meta.requirements && <p className="muted">Keywords: {meta.requirements.keywords.join(", ") || "none"}</p>}
        </section>
      )}
      {tab === "cv" && <LaTeXPanel title="CV" tex={detail.cvTex} pdf={detail.cvPdf} artifact="cvTex" appId={id} onSaved={() => void reload()} />}
      {tab === "letter" && <LaTeXPanel title="Cover letter" tex={detail.letterTex} pdf={detail.letterPdf} artifact="letterTex" appId={id} onSaved={() => void reload()} />}
      {tab === "form" && (
        <section className="panel">
          <h2>Form plan</h2>
          <pre className="pre">{JSON.stringify(detail.formPlan, null, 2)}</pre>
        </section>
      )}
      {tab === "feedback" && (
        <section className="panel">
          <h2>Feedback</h2>
          <div className="row">
            <select value={feedbackScope} onChange={(event) => setFeedbackScope(event.target.value)}>
              {["general", "cv", "letter", "plan"].map((scope) => <option key={scope}>{scope}</option>)}
            </select>
            <input value={feedbackText} placeholder="What should change?" onChange={(event) => setFeedbackText(event.target.value)} />
            <button onClick={() => void addFeedback()}>Add feedback</button>
          </div>
          <ul className="feedback-list">
            {meta.feedback.map((item) => (
              <li key={item.id}>
                <span className={`badge ${item.status === "open" ? "status-needs_review" : "status-approved"}`}>{item.scope} · {item.status}</span>
                {item.text}
              </li>
            ))}
          </ul>
          {detail.feedback.map((file) => <details key={file.file}><summary>{file.file}</summary><pre className="pre">{file.text}</pre></details>)}
        </section>
      )}
      {tab === "activity" && (
        <section className="panel">
          <h2>Run activity</h2>
          <RunLog runId={runId} />
        </section>
      )}
    </div>
  );
}

type CsvRow = CsvResponse["rows"][number];

const EMPTY_ROW: CsvRow = {
  id: "",
  name: "",
  company: "",
  links: "",
  deadline: "",
  requirements: "",
  location: "",
  notes: "",
};

const CSV_COLUMNS: (keyof CsvRow)[] = [
  "id",
  "name",
  "company",
  "links",
  "deadline",
  "requirements",
  "location",
  "notes",
];

function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

function rowsToCsv(rows: CsvRow[]): string {
  const header = CSV_COLUMNS.join(",");
  const lines = rows.map((row) => CSV_COLUMNS.map((col) => csvEscape(row[col] ?? "")).join(","));
  return [header, ...lines].join("\n") + "\n";
}

function CsvEditor() {
  const [raw, setRaw] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [draft, setDraft] = useState<CsvRow | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<CsvResponse>("/api/csv");
      setRaw(result.raw);
      setRows(result.rows);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!draft) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDialog();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [draft]);

  const persistRaw = async (nextRaw: string) => {
    const result = await put<CsvResponse>("/api/csv", { raw: nextRaw });
    setRaw(result.raw);
    setRows(result.rows);
    setMessage(`Saved ${result.rows.length} position${result.rows.length === 1 ? "" : "s"}${result.warnings.length ? ` · ${result.warnings.join("; ")}` : ""}`);
  };

  const saveRaw = async () => {
    try {
      await persistRaw(raw);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const openNew = () => {
    setEditingIndex(null);
    setDraft({ ...EMPTY_ROW });
  };

  const openEdit = (index: number) => {
    setEditingIndex(index);
    setDraft({ ...rows[index]! });
  };

  const closeDialog = () => {
    setDraft(null);
    setEditingIndex(null);
  };

  const saveDraft = async () => {
    if (!draft) return;
    if (!draft.name.trim()) {
      setMessage("Name is required.");
      return;
    }
    const next = [...rows];
    if (editingIndex === null) next.push(draft);
    else next[editingIndex] = draft;
    try {
      await persistRaw(rowsToCsv(next));
      closeDialog();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const deleteDraft = async () => {
    if (editingIndex === null) return;
    const row = rows[editingIndex];
    if (!window.confirm(`Delete position "${row?.name || row?.id || "this row"}"?`)) return;
    const next = rows.filter((_, i) => i !== editingIndex);
    try {
      await persistRaw(rowsToCsv(next));
      closeDialog();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Open positions</h1>
          <p className="muted">CSV is the source of truth. Saving reindexes applications.</p>
        </div>
        <div className="table-actions">
          <button className="ghost" onClick={() => setShowRaw((v) => !v)}>{showRaw ? "Hide raw CSV" : "Edit raw CSV"}</button>
          <button onClick={openNew}>Add position</button>
        </div>
      </div>
      <ErrorBox message={message} />

      <section className="panel">
        <table className="table compact">
          <thead>
            <tr>
              <th>Name</th>
              <th>Company</th>
              <th>Deadline</th>
              <th>Location</th>
              <th>Links</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={5} className="muted">No positions yet. Add one to get started.</td></tr>
            ) : rows.map((row, index) => (
              <tr key={row.id || `${row.name}-${index}`} onClick={() => openEdit(index)}>
                <td><strong>{row.name || "Untitled"}</strong><div className="muted small">{row.id || "id will be generated"}</div></td>
                <td>{row.company || "—"}</td>
                <td>{row.deadline || "—"}</td>
                <td>{row.location || "—"}</td>
                <td className="truncate">{row.links || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small" style={{ marginTop: 10 }}>Click a row to edit.</p>
      </section>

      {showRaw && (
        <section className="panel">
          <div className="page-head" style={{ marginBottom: 12 }}>
            <div>
              <h2>Raw CSV</h2>
              <p className="muted">Advanced: edit the CSV directly. Saving raw CSV overrides the table.</p>
            </div>
            <button className="ghost" onClick={() => void saveRaw()}>Save raw CSV</button>
          </div>
          <textarea className="csv-text" spellCheck={false} value={raw} onChange={(event) => setRaw(event.target.value)} />
        </section>
      )}

      {draft && (
        <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog(); }}>
          <div className="dialog" role="dialog" aria-modal="true" aria-label={editingIndex === null ? "Add position" : "Edit position"}>
            <div className="dialog-head">
              <div>
                <h2>{editingIndex === null ? "Add position" : "Edit position"}</h2>
                <p className="muted">Fill in the details. The CSV and application record will be updated when you save.</p>
              </div>
              <button className="ghost" onClick={closeDialog}>Close</button>
            </div>

            <div className="dialog-grid">
              <div className="field">
                <label htmlFor="pos-name">Name *</label>
                <input id="pos-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Senior Frontend Engineer" />
              </div>
              <div className="field">
                <label htmlFor="pos-company">Company</label>
                <input id="pos-company" value={draft.company} onChange={(e) => setDraft({ ...draft, company: e.target.value })} placeholder="e.g. Acme" />
              </div>
              <div className="field">
                <label htmlFor="pos-deadline">Deadline</label>
                <input id="pos-deadline" type="date" value={draft.deadline} onChange={(e) => setDraft({ ...draft, deadline: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pos-location">Location</label>
                <input id="pos-location" value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} placeholder="e.g. Remote / Berlin" />
              </div>
              <div className="field full">
                <label htmlFor="pos-links">Links</label>
                <input id="pos-links" value={draft.links} onChange={(e) => setDraft({ ...draft, links: e.target.value })} placeholder="https://... (separate multiple with ;)" />
              </div>
              <div className="field full">
                <label htmlFor="pos-req">Requirements / notes for you</label>
                <textarea id="pos-req" value={draft.requirements} onChange={(e) => setDraft({ ...draft, requirements: e.target.value })} placeholder="Key requirements or anything to remember" />
              </div>
              <div className="field full">
                <label htmlFor="pos-notes">Notes</label>
                <textarea id="pos-notes" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder="Any other notes" />
              </div>
              <div className="field">
                <label htmlFor="pos-id">ID (optional)</label>
                <input id="pos-id" value={draft.id} onChange={(e) => setDraft({ ...draft, id: e.target.value })} placeholder="auto generated from name/company" />
              </div>
            </div>

            <div className="dialog-actions">
              <div>
                {editingIndex !== null && <button className="danger" onClick={() => void deleteDraft()}>Delete</button>}
              </div>
              <div className="right">
                <button className="ghost" onClick={closeDialog}>Cancel</button>
                <button onClick={() => void saveDraft()}>{editingIndex === null ? "Add position" : "Save changes"}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Settings() {
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [mcp, setMcp] = useState<unknown>(null);
  const [latex, setLatex] = useState<unknown>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    void loadPublicConfig().then(setConfig);
    api("/api/mcp/status").then(setMcp).catch(() => undefined);
    api("/api/latex/health").then(setLatex).catch(() => undefined);
  }, []);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Settings</h1><p className="muted">Configuration lives in .env and config/llm.yaml.</p></div></div>
      <section className="panel">
        <h2>LLM</h2>
        <pre className="pre">{JSON.stringify(config, null, 2) ?? "Not loaded"}</pre>
        <button className="ghost" onClick={() => void post("/api/config/reload").then(() => setMessage("Config reloaded"))}>Reload config</button>
      </section>
      <section className="panel"><h2>MCP servers</h2><pre className="pre">{JSON.stringify(mcp, null, 2)}</pre></section>
      <section className="panel"><h2>LaTeX</h2><pre className="pre">{JSON.stringify(latex, null, 2)}</pre></section>
      <ErrorBox message={message} />
    </div>
  );
}

export function App() {
  const [route, setRoute] = useState<Route>({ view: "overview" });
  const [theme, setTheme] = useState("dark");
  useEffect(() => {
    void loadPublicConfig().then((config) => {
      if (!config) return;
      setTheme(config.theme);
      document.documentElement.dataset.theme = config.theme;
      if (config.theme === "custom") {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = apiUrl("/api/theme.css");
        document.head.appendChild(link);
      }
    });
  }, []);

  const nav = (view: View) => setRoute({ view });
  const open = (id: string) => setRoute({ view: "detail", id });

  return (
    <ErrorBoundary>
      <div className="app" data-theme={theme}>
        <aside className="sidebar">
          <div className="brand"><span className="brand-mark">AA</span><span>Application Assistant</span></div>
          <nav>
            {([["overview", "Overview"], ["applications", "Applications"], ["csv", "Open positions (CSV)"], ["settings", "Settings"]] as const).map(([view, label]) => (
              <button key={view} className={route.view === view ? "nav active" : "nav"} onClick={() => nav(view)}>{label}</button>
            ))}
          </nav>
          <div className="sidebar-foot">Local only · no auto-submit</div>
        </aside>
        <main className="main">
          {route.view === "overview" && <Dashboard onOpen={open} />}
          {route.view === "applications" && <Applications onOpen={open} />}
          {route.view === "csv" && <CsvEditor />}
          {route.view === "settings" && <Settings />}
          {route.view === "detail" && route.id && <ApplicationDetail id={route.id} onBack={() => nav("applications")} />}
        </main>
      </div>
    </ErrorBoundary>
  );
}

export function useRouteMemo(route: Route) {
  return useMemo(() => route, [route]);
}
