import { useEffect, useState } from "react";

export type WorkerState = "working" | "stuck" | "stopped" | "rate_limited" | "idle";
export type JobState = "waiting" | "in_progress" | "done" | "failed";

export interface PanelWorker {
  id: string; type: string; state: WorkerState; current_job_id: string | null;
  last_heartbeat: number | null; rate_limit_reset_at: number | null;
}
export interface PanelJob {
  id: string; title: string; state: JobState; worker_id: string | null; claimed_at: number | null;
  attempts: number; result_summary: string | null; error: string | null;
}
export interface PanelEvent { id: number; ts: number; level: string; kind: string; worker_id: string | null; job_id: string | null; message: string }
export interface PanelStatus { workers: PanelWorker[]; jobs: PanelJob[]; events: PanelEvent[] }
export interface PanelSource { name: string; url: string }

export type Connection = "connecting" | "live" | "offline";

/** Live Panel data from one backend via SSE (no polling). Both Scrivio and Foreman expose the same contract. */
export function usePanelSource(source: PanelSource) {
  const [data, setData] = useState<PanelStatus | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting");

  useEffect(() => {
    setConnection("connecting");
    const es = new EventSource(`${source.url.replace(/\/$/, "")}/api/panel/stream`);
    es.addEventListener("status", (e) => {
      setData(JSON.parse((e as MessageEvent).data) as PanelStatus);
      setConnection("live");
    });
    es.onerror = () => setConnection("offline"); // EventSource reconnects by itself
    return () => es.close();
  }, [source.url]);

  return { data, connection };
}
