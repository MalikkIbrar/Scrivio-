/**
 * REST API client for the FastAPI research backend.
 * All endpoints match the API contract in the Architecture docs.
 */

export interface ResearchSession {
  sessionId: string;
}

export interface Paper {
  title: string;
  authors: string[];
  year: number;
  source: string;
  downloadUrl?: string;
}

export interface ResearchOutput {
  markdown: string;
  citations: { id: string; text: string; source: string; page?: number }[];
  graphs: string[];
}

class ResearchApiClient {
  private baseUrl: string = "";

  setBaseUrl(url: string) {
    this.baseUrl = url.replace(/\/$/, "");
  }

  get isConfigured() {
    return this.baseUrl.length > 0;
  }

  private async request<T>(path: string, options?: RequestInit): Promise<T> {
    if (!this.baseUrl) throw new Error("Backend URL not configured");

    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "Unknown error");
      throw new Error(`API error [${res.status}]: ${body}`);
    }

    return res.json();
  }

  /** Start a new research session */
  async startResearch(query: string, settings?: { citationFormat?: string; focusAreas?: string[] }): Promise<ResearchSession> {
    return this.request("/api/research/start", {
      method: "POST",
      body: JSON.stringify({ query, settings: settings ?? {} }),
    });
  }

  /** Get papers found in a session */
  async getSessionPapers(sessionId: string): Promise<{ papers: Paper[] }> {
    return this.request(`/api/session/${sessionId}/papers`);
  }

  /** Get final research output */
  async getSessionOutput(sessionId: string): Promise<ResearchOutput> {
    return this.request(`/api/session/${sessionId}/output`);
  }

  /** Push API keys to backend */
  async setApiKeys(keys: Record<string, string>): Promise<{ success: boolean }> {
    return this.request("/api/settings/keys", {
      method: "POST",
      body: JSON.stringify(keys),
    });
  }

  /** Health check — supports both old and new backend route */
  async healthCheck(): Promise<{ status: string }> {
    try {
      return await this.request("/api/v1/health");
    } catch {
      return this.request("/api/health");
    }
  }
}

// Singleton instance
export const researchApi = new ResearchApiClient();
