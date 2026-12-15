import { useEffect, useMemo, useState } from "react";
import { Activity, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import {
  usePanelSource, type PanelSource, type PanelWorker, type PanelJob, type PanelEvent, type JobState, type WorkerState,
} from "@/hooks/usePanelSource";

const STORAGE_KEY = "panel_sources";

function defaultSources(): PanelSource[] {
  const env = import.meta.env as Record<string, string | undefined>;
  if (env.VITE_PANEL_SOURCES) {
    try { return JSON.parse(env.VITE_PANEL_SOURCES) as PanelSource[]; } catch { /* fall through */ }
  }
  const list: PanelSource[] = [
    { name: "Scrivio", url: env.VITE_API_URL || "http://localhost:8000" },
    { name: "Foreman", url: env.VITE_FOREMAN_URL || "http://localhost:8000" },
  ];
  return list.filter((s, i) => list.findIndex((o) => o.url === s.url) === i);
}

function loadSources(): PanelSource[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return JSON.parse(saved) as PanelSource[];
  } catch { /* ignore */ }
  return defaultSources();
}

const WORKER_STYLE: Record<WorkerState, string> = {
  working: "bg-primary text-primary-foreground",
  idle: "bg-secondary text-secondary-foreground",
  stuck: "bg-[hsl(var(--agent-pending))] text-background",
  stopped: "bg-destructive text-destructive-foreground",
  rate_limited: "bg-accent text-accent-foreground",
};

const COLUMNS: { state: JobState; label: string }[] = [
  { state: "waiting", label: "Waiting" },
  { state: "in_progress", label: "In progress" },
  { state: "done", label: "Done" },
  { state: "failed", label: "Failed" },
];

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

const ago = (now: number, ts: number | null) => (ts ? `${Math.max(0, Math.round(now - ts))}s ago` : "never");
const countdown = (now: number, ts: number | null) => {
  if (!ts) return null;
  const s = Math.max(0, Math.round(ts - now));
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
};

interface Tagged<T> { source: string; item: T }

function SourceLoader({ source, onData }: { source: PanelSource; onData: (name: string, d: ReturnType<typeof usePanelSource>) => void }) {
  const res = usePanelSource(source);
  useEffect(() => { onData(source.name, res); }, [res.data, res.connection]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function PanelPage() {
  const [sources, setSources] = useState<PanelSource[]>(loadSources);
  const [results, setResults] = useState<Record<string, ReturnType<typeof usePanelSource>>>({});
  const [draft, setDraft] = useState({ name: "", url: "" });
  const now = useNow();

  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(sources)); }, [sources]);

  const workers = useMemo(() => Object.entries(results).flatMap(([source, r]) =>
    (r.data?.workers ?? []).map((item): Tagged<PanelWorker> => ({ source, item }))), [results]);
  const jobs = useMemo(() => Object.entries(results).flatMap(([source, r]) =>
    (r.data?.jobs ?? []).map((item): Tagged<PanelJob> => ({ source, item }))), [results]);
  const events = useMemo(() => Object.entries(results).flatMap(([source, r]) =>
    (r.data?.events ?? []).map((item): Tagged<PanelEvent> => ({ source, item })))
    .sort((a, b) => b.item.ts - a.item.ts).slice(0, 80), [results]);

  const jobTitle = (source: string, id: string | null) => jobs.find((j) => j.source === source && j.item.id === id)?.item.title;

  return (
    <div className="h-screen overflow-auto p-6 space-y-6" data-testid="panel-page">
      <header className="flex flex-wrap items-center gap-3">
        <Activity className="w-6 h-6 text-primary" />
        <h1 className="font-display text-2xl font-bold">Operations Panel</h1>
        <div className="flex flex-wrap gap-2 ml-auto items-center">
          {sources.map((s) => (
            <Badge key={s.url} variant="outline" className="gap-2" data-testid={`source-${s.name}`}>
              <span className={cn("w-2 h-2 rounded-full", results[s.name]?.connection === "live" ? "bg-primary" : "bg-destructive")} />
              {s.name} <span className="text-muted-foreground font-mono">{s.url}</span>
              <button aria-label={`Remove ${s.name}`} onClick={() => setSources(sources.filter((o) => o.url !== s.url))}><X className="w-3 h-3" /></button>
            </Badge>
          ))}
          <form className="flex gap-1" onSubmit={(e) => {
            e.preventDefault();
            if (draft.name && draft.url) { setSources([...sources, draft]); setDraft({ name: "", url: "" }); }
          }}>
            <Input className="h-8 w-28" placeholder="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <Input className="h-8 w-52" placeholder="http://host:port" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
            <Button size="sm" type="submit" aria-label="Add source"><Plus className="w-4 h-4" /></Button>
          </form>
        </div>
      </header>

      {sources.map((s) => <SourceLoader key={s.url} source={s} onData={(name, r) => setResults((p) => ({ ...p, [name]: r }))} />)}

      <section aria-label="Workers">
        <h2 className="text-sm font-mono text-muted-foreground mb-2">WORKERS ({workers.length})</h2>
        <div className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-4" data-testid="workers-grid">
          {workers.length === 0 && <p className="text-sm text-muted-foreground">No workers have reported yet.</p>}
          {workers.map(({ source, item: w }) => (
            <Card key={`${source}/${w.id}`} data-testid={`worker-${w.id}`}>
              <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm font-mono truncate">{w.id}</CardTitle>
                <Badge className={WORKER_STYLE[w.state]} data-testid={`state-${w.id}`}>{w.state.replace("_", " ")}</Badge>
              </CardHeader>
              <CardContent className="text-xs space-y-1 text-muted-foreground">
                <div>{source} · {w.type}</div>
                <div>Job: <span className="text-foreground">{jobTitle(source, w.current_job_id) ?? "—"}</span></div>
                <div>Heartbeat: <span className={cn(w.state === "stopped" && "text-destructive")}>{ago(now, w.last_heartbeat)}</span></div>
                {w.state === "rate_limited" && w.rate_limit_reset_at && (
                  <div data-testid={`reset-${w.id}`}>Rate limit resets in <span className="text-foreground">{countdown(now, w.rate_limit_reset_at)}</span></div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>

      <section aria-label="Jobs board">
        <h2 className="text-sm font-mono text-muted-foreground mb-2">JOBS ({jobs.length})</h2>
        <div className="grid gap-3 grid-cols-1 md:grid-cols-4" data-testid="jobs-board">
          {COLUMNS.map((col) => {
            const items = jobs.filter((j) => j.item.state === col.state);
            return (
              <div key={col.state} className="rounded-lg border border-border bg-card/50 p-2" data-testid={`col-${col.state}`}>
                <div className="flex justify-between text-xs font-mono mb-2 px-1"><span>{col.label}</span><span>{items.length}</span></div>
                <div className="space-y-2">
                  {items.map(({ source, item: j }) => (
                    <Card key={`${source}/${j.id}`} className="p-2 text-xs" data-testid={`job-${j.id}`}>
                      <div className="font-medium text-foreground truncate">{j.title}</div>
                      <div className="text-muted-foreground">{source}{j.worker_id ? ` · ${j.worker_id}` : ""}{j.attempts ? ` · attempt ${j.attempts + (j.state === "in_progress" ? 1 : 0)}` : ""}</div>
                      {j.error && j.state !== "done" && <div className="text-destructive mt-1 line-clamp-2">{j.error}</div>}
                    </Card>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section aria-label="Live results feed">
        <h2 className="text-sm font-mono text-muted-foreground mb-2">LIVE FEED</h2>
        <Card><ScrollArea className="h-64"><ul className="p-3 space-y-1 text-xs font-mono" data-testid="feed">
          {events.length === 0 && <li className="text-muted-foreground">Waiting for events…</li>}
          {events.map(({ source, item: e }) => (
            <li key={`${source}/${e.id}`} className={cn(e.level === "error" && "text-destructive", e.level === "warn" && "text-[hsl(var(--agent-pending))]")}>
              <span className="text-muted-foreground">{new Date(e.ts * 1000).toLocaleTimeString()} [{source}]</span> {e.message}
            </li>
          ))}
        </ul></ScrollArea></Card>
      </section>
    </div>
  );
}
