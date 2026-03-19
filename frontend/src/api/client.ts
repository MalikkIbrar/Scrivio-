/**
 * ResearchPilot API client
 * Connects to FastAPI backend at localhost:8000
 */

const API_BASE = (import.meta.env.VITE_API_URL as string) || "http://localhost:8000";

function authHeader(): Record<string, string> {
  const token = localStorage.getItem("auth_token") || "dev-token";
  return { Authorization: `Bearer ${token}` };
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: `HTTP ${res.status}` }));
    throw new Error((err as { message?: string }).message || `Request failed with status ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export interface PaperCreateRequest {
  topic: string;
  paper_type: string;
  citation_style?: string;
  quality_level?: string;
  file_ids?: string[];
  graph_ids?: string[];
}

export interface PaperCreateResponse {
  paper_id: string;
  status: string;
  stream_url: string;
  estimated_minutes: number;
}

export interface SSEEventData {
  agent: string;
  progress: number;
  message: string;
}

export interface PaperResult {
  paper_id: string;
  status: string;
  word_count?: number;
  final_paper?: string;
  citations?: Array<{ title: string; authors: string[]; year: string; doi: string; url: string }>;
  figures?: Array<{ filename: string; caption: string; section_placement: string }>;
  sections?: Array<{ title: string; content: string }>;
}

export interface UploadResponse {
  file_id: string;
  filename: string;
  file_type: string;
  chunks_count: number;
}

export interface CreditsResponse {
  credits_remaining: number;
  plan: string;
}

export const AGENT_LABELS: Record<string, string> = {
  orchestrator: "Setting up...",
  researcher: "Searching academic databases...",
  outline_planner: "Planning paper structure...",
  writer: "Writing paper...",
  graph_placer: "Placing figures...",
  reviewer: "Reviewing quality...",
  humanizer: "Finalizing paper...",
};

export const api = {
  createPaper: (data: PaperCreateRequest): Promise<PaperCreateResponse> =>
    fetch(`${API_BASE}/api/v1/papers/create`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader() },
      body: JSON.stringify(data),
    }).then(handleResponse<PaperCreateResponse>),

  streamPaperStatus: (
    paperId: string,
    onEvent: (data: SSEEventData) => void,
    onError: (data: { message: string }) => void,
    onComplete: (data: SSEEventData) => void,
  ): (() => void) => {
    const url = `${API_BASE}/api/v1/papers/${paperId}/stream`;
    const es = new EventSource(url);

    es.onmessage = (e) => {
      try {
        const parsed = JSON.parse(e.data) as { event: string; data: SSEEventData };
        if (parsed.event === "complete") {
          onComplete(parsed.data);
          es.close();
        } else if (parsed.event === "error") {
          onError(parsed.data as unknown as { message: string });
          es.close();
        } else {
          onEvent(parsed.data);
        }
      } catch {
        // ignore parse errors
      }
    };

    es.onerror = () => {
      onError({ message: "Connection lost. Please refresh." });
      es.close();
    };

    return () => es.close();
  },

  getPaper: (paperId: string): Promise<PaperResult> =>
    fetch(`${API_BASE}/api/v1/papers/${paperId}`, {
      headers: authHeader(),
    }).then(handleResponse<PaperResult>),

  regenerateSection: (paperId: string, sectionTitle: string, instructions: string): Promise<{ section_title: string; content: string }> =>
    fetch(`${API_BASE}/api/v1/papers/${paperId}/regenerate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader() },
      body: JSON.stringify({ section_title: sectionTitle, instructions }),
    }).then(handleResponse),

  exportPaper: async (paperId: string, format: "docx" | "pdf" | "latex" | "markdown"): Promise<void> => {
    const res = await fetch(`${API_BASE}/api/v1/papers/${paperId}/export/${format}`, {
      headers: authHeader(),
    });
    if (!res.ok) throw new Error("Export failed");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `paper.${format === "latex" ? "tex" : format}`;
    a.click();
    URL.revokeObjectURL(url);
  },

  uploadFiles: (files: FileList | File[]): Promise<UploadResponse[]> => {
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("files", f));
    return fetch(`${API_BASE}/api/v1/upload/files`, {
      method: "POST",
      headers: authHeader(),
      body: fd,
    }).then(handleResponse<UploadResponse[]>);
  },

  uploadGraphs: (files: FileList | File[]): Promise<UploadResponse[]> => {
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("files", f));
    return fetch(`${API_BASE}/api/v1/upload/graphs`, {
      method: "POST",
      headers: authHeader(),
      body: fd,
    }).then(handleResponse<UploadResponse[]>);
  },

  getCredits: (): Promise<CreditsResponse> =>
    fetch(`${API_BASE}/api/v1/users/credits`, {
      headers: authHeader(),
    }).then(handleResponse<CreditsResponse>),

  register: (email: string, password: string): Promise<{ token: string; user_id: string }> =>
    fetch(`${API_BASE}/api/v1/users/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }).then(handleResponse),

  login: (email: string, password: string): Promise<{ token: string; user_id: string }> =>
    fetch(`${API_BASE}/api/v1/users/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    }).then(handleResponse),

  healthCheck: (): Promise<{ status: string; version: string }> =>
    fetch(`${API_BASE}/api/v1/health`).then(handleResponse),
};
