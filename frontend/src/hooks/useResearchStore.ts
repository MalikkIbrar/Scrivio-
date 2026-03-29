import { useState, useCallback, useEffect, useRef } from "react";
import { useWebSocket, type ConnectionStatus, type WsAgentStatusMsg, type WsChatMsg, type WsPipelineCompleteMsg, type WsErrorMsg } from "./useWebSocket";
import { researchApi } from "@/lib/researchApi";
import { api, type PaperResult } from "@/api/client";
import { toast } from "@/hooks/use-toast";

const DEFAULT_BACKEND_URL = (import.meta.env.VITE_API_URL as string) || "http://localhost:8000";

export type AgentStatus = "idle" | "running" | "error" | "complete" | "pending";

export interface AgentState {
  id: string;
  name: string;
  role: string;
  status: AgentStatus;
  description: string;
  progress?: number;
  lastMessage?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "brain" | "system";
  content: string;
  timestamp: Date;
  agentSource?: string;
}

export interface ApiKeyConfig {
  id: string;
  label: string;
  description: string;
  agentGroup: "brain" | "worker";
  provider: string;
  value: string;
  isSet: boolean;
}

// Agent name → card ID mapping
const AGENT_MAP: Record<string, string> = {
  orchestrator: "brain",
  researcher: "web-searcher",
  outline_planner: "rag-retrieval",
  writer: "writer",
  graph_placer: "data-scientist",
  reviewer: "reviewer",
  humanizer: "pdf-parser",
};

const AGENT_LABELS: Record<string, string> = {
  orchestrator: "🧠 Brain",
  researcher: "🔍 Web Searcher",
  outline_planner: "📋 RAG Retrieval",
  writer: "✍️ Writer",
  graph_placer: "📊 Data Scientist",
  reviewer: "🔬 Reviewer",
  humanizer: "✨ PDF Parser",
};

const AGENT_DISPLAY: Record<string, string> = {
  orchestrator: "Brain", researcher: "Web Searcher",
  outline_planner: "RAG Retrieval", writer: "Writer",
  graph_placer: "Data Scientist", reviewer: "Reviewer",
  humanizer: "PDF Parser",
};

// Fixed pipeline sequence — backend names, used for "previous agent" lookup in SSE handler
const PIPELINE_SEQUENCE = [
  "orchestrator", "researcher", "outline_planner",
  "writer", "graph_placer", "reviewer", "humanizer",
];

// Frontend card IDs in exact pipeline order — used for index-based reconciliation
const FRONTEND_SEQUENCE = [
  "brain", "web-searcher", "rag-retrieval",
  "writer", "data-scientist", "reviewer", "pdf-parser",
];

const DEFAULT_AGENTS: AgentState[] = [
  { id: "brain",          name: "Brain",          role: "Orchestrator", status: "idle", description: "Central orchestrator managing all worker agents",    progress: 0 },
  { id: "web-searcher",   name: "Web Searcher",   role: "Research",     status: "idle", description: "Crawls academic databases and fetches papers",       progress: 0 },
  { id: "pdf-parser",     name: "PDF Parser",     role: "Extraction",   status: "idle", description: "Extracts text, tables, and graphs from PDFs",        progress: 0 },
  { id: "rag-retrieval",  name: "RAG Retrieval",  role: "Retrieval",    status: "idle", description: "Queries vectorized PDFs for specific data",          progress: 0 },
  { id: "writer",         name: "Writer",         role: "Drafting",     status: "idle", description: "Drafts literature reviews section by section",       progress: 0 },
  { id: "data-scientist", name: "Data Scientist", role: "Visualization",status: "idle", description: "Generates graphs from extracted data",               progress: 0 },
  { id: "reviewer",       name: "Reviewer",       role: "Verification", status: "idle", description: "Cross-checks claims and formats citations",          progress: 0 },
];

const DEFAULT_API_KEYS: ApiKeyConfig[] = [
  { id: "backend-url", label: "Backend URL", description: "FastAPI backend endpoint", agentGroup: "brain", provider: "Backend", value: DEFAULT_BACKEND_URL, isSet: true },
  { id: "groq-key", label: "Groq API Key", description: "Used by Researcher, Outline Planner, Graph Placer (llama-3.3-70b)", agentGroup: "brain", provider: "Groq", value: "", isSet: false },
  { id: "deepseek-key", label: "DeepSeek API Key", description: "Used by Writer (standard/publication_ready), Reviewer, Humanizer", agentGroup: "worker", provider: "DeepSeek", value: "", isSet: false },
];

export function useResearchStore() {
  const [agents, setAgents] = useState<AgentState[]>(DEFAULT_AGENTS);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "1", role: "system", content: "Research Agent System initialized. Configure your API keys in Settings, then start a research session.", timestamp: new Date() },
  ]);
  const [apiKeys, setApiKeys] = useState<ApiKeyConfig[]>(() => {
    const STORE_VERSION = "v2";
    const saved = localStorage.getItem("research-api-keys");
    const savedVersion = localStorage.getItem("research-api-keys-version");
    if (saved && savedVersion === STORE_VERSION) {
      try {
        const parsed: ApiKeyConfig[] = JSON.parse(saved);
        return DEFAULT_API_KEYS.map(def => {
          const found = parsed.find(p => p.id === def.id);
          if (found) {
            if (def.id === "backend-url" && !found.value) return { ...def, value: DEFAULT_BACKEND_URL, isSet: true };
            return { ...def, value: found.value, isSet: found.isSet };
          }
          return def;
        });
      } catch { return DEFAULT_API_KEYS; }
    }
    localStorage.setItem("research-api-keys-version", STORE_VERSION);
    return DEFAULT_API_KEYS;
  });

  const [isProcessing, setIsProcessing] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("disconnected");
  const [lastResult, setLastResult] = useState<WsPipelineCompleteMsg["result"] | null>(null);
  const [currentPaper, setCurrentPaper] = useState<PaperResult | null>(null);
  const [activePaperId, setActivePaperId] = useState<string | null>(null);
  // Activity log: last 20 real SSE events only
  const [activityLog, setActivityLog] = useState<Array<{ time: string; agent: string; msg: string; type: "event" | "complete" | "error" }>>([]);

  const stopStreamRef = useRef<(() => void) | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastEventCountRef = useRef<number>(0);
  // Track which agent is currently running so SSE can mark previous as complete
  const currentAgentRef = useRef<string>("");

  const addMessage = useCallback((msg: Omit<ChatMessage, "id" | "timestamp">) => {
    setMessages(prev => [...prev, { ...msg, id: Date.now().toString() + Math.random(), timestamp: new Date() }]);
  }, []);

  const appendLog = useCallback((agent: string, msg: string, type: "event" | "complete" | "error" = "event") => {
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setActivityLog(prev => [...prev.slice(-19), { time, agent, msg, type }]);
  }, []);

  // ── On mount: health check + reconnect to any active paper ──────────
  useEffect(() => {
    console.log('>> AGENT_MAP:', JSON.stringify(AGENT_MAP));
    api.healthCheck()
      .then(() => setConnectionStatus("connected"))
      .catch(() => setConnectionStatus("disconnected"));

    const savedPaperId = localStorage.getItem("active_paper_id");
    if (savedPaperId) {
      api.getPaper(savedPaperId).then(paper => {
        if (paper.status === "running" || paper.status === "queued") {
          setActivePaperId(savedPaperId);
          setIsProcessing(true);

          // Seed agent cards from historical events immediately
          api.getPaperEvents(savedPaperId).then((result) => {
            const { events } = result;
            const source = (result as { events: typeof events; source?: string }).source;
            const updates = events.filter(e => e.event === "agent_update");

            if (source === "redis" && updates.length > 0) {
              const lastEvent = updates[updates.length - 1];
              const lastFrontendId = AGENT_MAP[lastEvent.data.agent] || lastEvent.data.agent;
              const lastIdx = FRONTEND_SEQUENCE.indexOf(lastFrontendId);
              const stateMap: Record<string, { progress: number; message: string }> = {};
              for (const ev of updates) {
                const fid = AGENT_MAP[ev.data.agent] || ev.data.agent;
                stateMap[fid] = { progress: ev.data.progress, message: ev.data.message };
              }
              currentAgentRef.current = lastEvent.data.agent;
              setAgents(prev => prev.map(a => {
                const idx = FRONTEND_SEQUENCE.indexOf(a.id);
                if (idx < 0) return a;
                if (idx < lastIdx) { const s = stateMap[a.id]; return { ...a, status: "complete" as AgentStatus, progress: s?.progress ?? 100, lastMessage: s?.message }; }
                if (idx === lastIdx) { const s = stateMap[a.id]; return { ...a, status: "running" as AgentStatus, progress: s?.progress ?? lastEvent.data.progress, lastMessage: s?.message ?? lastEvent.data.message }; }
                return { ...a, status: "idle" as AgentStatus, progress: 0, lastMessage: undefined };
              }));
            } else {
              setAgents(prev => prev.map(a => a.id === "brain"
                ? { ...a, status: "running" as AgentStatus, progress: 5, lastMessage: "Pipeline running..." }
                : a));
            }
          }).catch(() => {
            setAgents(prev => prev.map(a => a.id === "brain"
              ? { ...a, status: "pending", lastMessage: "Reconnecting...", progress: 0 }
              : a));
          });

          // Restart SSE stream for live events
          const stopStream = api.streamPaperStatus(
            savedPaperId,
            (data) => {
              console.log(">> SSE Data (reconnect):", data);
              const frontendId = AGENT_MAP[data.agent] || data.agent;
              const currentIdx = FRONTEND_SEQUENCE.indexOf(frontendId);
              const prevId = currentIdx > 0 ? FRONTEND_SEQUENCE[currentIdx - 1] : null;
              setAgents(prev => prev.map(a => {
                if (a.id === frontendId) return { ...a, status: "running" as AgentStatus, progress: data.progress, lastMessage: data.message };
                if (prevId && a.id === prevId) return { ...a, status: "complete" as AgentStatus };
                return a;
              }));
              appendLog(data.agent, `${AGENT_DISPLAY[data.agent] ?? data.agent} — ${data.message}`, "event");
              currentAgentRef.current = data.agent;
            },
            (err) => { appendLog("brain", `Error: ${err.message}`, "error"); },
            (data) => {
              api.getPaper(savedPaperId).then(p => {
                setCurrentPaper(p);
                setMessages(prev => {
                  if (prev.some(m => m.content.includes("Paper complete"))) return prev;
                  return [...prev, { id: Date.now().toString(), role: "brain" as const, content: `🎉 **Paper complete!** "${p.name}" — ${p.word_count?.toLocaleString()} words.\n\n👉 [View your paper](/output/${savedPaperId})`, timestamp: new Date(), agentSource: "Brain" }];
                });
              }).catch(() => {});
              setIsProcessing(false);
              setActivePaperId(null);
              localStorage.removeItem("active_paper_id");
              setTimeout(() => setAgents(DEFAULT_AGENTS), 3000);
            },
          );
          stopStreamRef.current = stopStream;

          addMessage({ role: "system", content: `🔄 Reconnected to paper "${paper.name}" — still ${paper.status}.` });

          const interval = setInterval(async () => {
            try {
              const p = await api.getPaper(savedPaperId);
              if (p.status === "complete") {
                clearInterval(interval);
                if (stopStreamRef.current) { stopStreamRef.current(); stopStreamRef.current = null; }
                setCurrentPaper(p);
                setIsProcessing(false);
                setActivePaperId(null);
                localStorage.removeItem("active_paper_id");
                setAgents(DEFAULT_AGENTS);
                setMessages(prev => {
                  if (prev.some(m => m.content.includes("Paper complete"))) return prev;
                  return [...prev, { id: Date.now().toString(), role: "brain" as const, content: `🎉 **Paper complete!** "${p.name}" — ${p.word_count?.toLocaleString()} words.\n\n👉 [View your paper](/output/${savedPaperId})`, timestamp: new Date(), agentSource: "Brain" }];
                });
              } else if (p.status === "failed") {
                clearInterval(interval);
                setIsProcessing(false);
                setActivePaperId(null);
                localStorage.removeItem("active_paper_id");
                setAgents(DEFAULT_AGENTS);
                addMessage({ role: "system", content: `❌ Pipeline failed.` });
              }
            } catch { /* ignore */ }
          }, 5000);
          pollIntervalRef.current = interval;
        } else {
          localStorage.removeItem("active_paper_id");
        }
      }).catch(() => localStorage.removeItem("active_paper_id"));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── WebSocket handlers (legacy, kept for compatibility) ──────────────
  const handleAgentStatus = useCallback((msg: WsAgentStatusMsg) => {
    setAgents(prev => prev.map(a =>
      a.id === msg.agentId ? { ...a, status: msg.status, lastMessage: msg.message, progress: msg.progress } : a
    ));
  }, []);
  const handleChatMessage = useCallback((msg: WsChatMsg) => {
    addMessage({ role: msg.role, content: msg.content, agentSource: msg.agentSource });
    if (msg.role === "brain") setIsProcessing(false);
  }, [addMessage]);
  const handlePipelineComplete = useCallback((msg: WsPipelineCompleteMsg) => {
    setIsProcessing(false);
    setLastResult(msg.result);
    setTimeout(() => setAgents(DEFAULT_AGENTS), 2000);
  }, []);
  const handleWsError = useCallback((msg: WsErrorMsg) => {
    if (msg.agentId) {
      setAgents(prev => prev.map(a =>
        a.id === msg.agentId ? { ...a, status: "error" as AgentStatus, lastMessage: msg.message } : a
      ));
    }
    toast({ title: "Pipeline Error", description: msg.message, variant: "destructive" });
  }, []);
  const handleConnectionChange = useCallback((s: ConnectionStatus) => {
    setConnectionStatus(s);
  }, []);

  const ws = useWebSocket({
    onAgentStatus: handleAgentStatus,
    onChatMessage: handleChatMessage,
    onPipelineComplete: handlePipelineComplete,
    onError: handleWsError,
    onConnectionChange: handleConnectionChange,
  });

  // ── Backend URL tracking ─────────────────────────────────────────────
  const backendUrl = apiKeys.find(k => k.id === "backend-url")?.value || "";
  const prevBackendUrlRef = useRef(backendUrl);
  useEffect(() => {
    if (backendUrl && backendUrl !== prevBackendUrlRef.current) {
      researchApi.setBaseUrl(backendUrl);
      ws.connect(backendUrl);
    } else if (!backendUrl && prevBackendUrlRef.current) {
      ws.disconnect();
    }
    prevBackendUrlRef.current = backendUrl;
  }, [backendUrl, ws]);

  // ── Actions ──────────────────────────────────────────────────────────
  const updateApiKey = useCallback((id: string, value: string) => {
    setApiKeys(prev => {
      const next = prev.map(k => k.id === id ? { ...k, value, isSet: value.length > 0 } : k);
      localStorage.setItem("research-api-keys", JSON.stringify(next));
      localStorage.setItem("research-api-keys-version", "v2");
      return next;
    });
  }, []);

  const connectBackend = useCallback(async () => {
    if (!backendUrl) {
      toast({ title: "No Backend URL", description: "Set your Backend URL in Settings first.", variant: "destructive" });
      return;
    }
    researchApi.setBaseUrl(backendUrl);
    try {
      await api.healthCheck();
      setConnectionStatus("connected");
      toast({ title: "Connected", description: "Successfully connected to backend." });
    } catch (e) {
      setConnectionStatus("error");
      toast({ title: "Connection Failed", description: e instanceof Error ? e.message : "Could not reach backend", variant: "destructive" });
    }
  }, [backendUrl]);

  const disconnectBackend = useCallback(() => {
    ws.disconnect();
    setConnectionStatus("disconnected");
    setAgents(DEFAULT_AGENTS);
  }, [ws]);

  const pushApiKeysToBackend = useCallback(async () => {
    if (!researchApi.isConfigured) {
      toast({ title: "Not connected", description: "Connect to backend first.", variant: "destructive" });
      return;
    }
    const keysMap: Record<string, string> = {};
    apiKeys.forEach(k => { if (k.value && k.id !== "backend-url") keysMap[k.id] = k.value; });
    try {
      await researchApi.setApiKeys(keysMap);
      toast({ title: "Keys Synced", description: "API keys pushed to backend." });
    } catch (e) {
      toast({ title: "Sync Failed", description: e instanceof Error ? e.message : "Unknown error", variant: "destructive" });
    }
  }, [apiKeys]);

  const cancelPaper = useCallback(async () => {
    if (!activePaperId) return;
    try { await api.cancelPaper(activePaperId); } catch { /* ignore */ }
    if (stopStreamRef.current) { stopStreamRef.current(); stopStreamRef.current = null; }
    if (pollIntervalRef.current) { clearInterval(pollIntervalRef.current); pollIntervalRef.current = null; }
    setIsProcessing(false);
    setActivePaperId(null);
    localStorage.removeItem("active_paper_id");
    setAgents(DEFAULT_AGENTS);
    addMessage({ role: "system", content: "⏹ Research cancelled." });
    toast({ title: "Cancelled", description: "Paper generation stopped." });
  }, [activePaperId, addMessage]);

  // ── sendMessage — the main paper generation flow ─────────────────────
  const sendMessage = useCallback((content: string, fileIds: string[] = [], graphIds: string[] = []) => {
    // FIX 4: Add user message once, never repeat
    setMessages(prev => [...prev, {
      id: Date.now().toString(),
      role: "user" as const,
      content,
      timestamp: new Date(),
    }]);
    setIsProcessing(true);

    if (!backendUrl) {
      setTimeout(() => {
        addMessage({
          role: "brain",
          content: "⚠️ **Backend not configured.** Set your Backend URL in Settings.",
          agentSource: "Brain",
        });
        setIsProcessing(false);
      }, 800);
      return;
    }

    api.createPaper({
      topic: content,
      paper_type: "research_paper",
      citation_style: "apa",
      quality_level: "standard",
      file_ids: fileIds,
      graph_ids: graphIds,
    }).then(({ paper_id, name: paper_name, estimated_minutes }) => {

      // FIX 4: Exactly 2 brain messages on start — deduplicated by content prefix
      setMessages(prev => {
        const hasStarted = prev.some(m => m.content.includes("Research started"));
        const hasPipeline = prev.some(m => m.content.includes("Pipeline running"));
        const toAdd: ChatMessage[] = [];
        if (!hasStarted) toAdd.push({
          id: Date.now().toString() + "a",
          role: "brain" as const,
          content: `✅ **Research started!** "${paper_name}"\nEstimated time: ~${estimated_minutes} minutes.`,
          timestamp: new Date(),
          agentSource: "Brain",
        });
        if (!hasPipeline) toAdd.push({
          id: Date.now().toString() + "b",
          role: "brain" as const,
          content: "Pipeline running — see agent cards for live progress",
          timestamp: new Date(),
          agentSource: "Brain",
        });
        return toAdd.length ? [...prev, ...toAdd] : prev;
      });

      // FIX 1: Reset ALL agents to idle/0 before starting
      setAgents(DEFAULT_AGENTS.map(a => ({ ...a, status: "idle" as AgentStatus, progress: 0, lastMessage: undefined })));
      currentAgentRef.current = "";

      setActivePaperId(paper_id);
      localStorage.setItem("active_paper_id", paper_id);
      setActivityLog([]); // clear log for new paper
      lastEventCountRef.current = 0; // reset event counter

      // POLLING: Replace SSE with /events REST polling every 3 seconds.
      // The /events endpoint reliably returns all Redis events (source: redis confirmed).
      // SSE was unreliable because it only delivers NEW events — polling gets ALL events.
      const pollInterval = setInterval(async () => {
        try {
          const result = await api.getPaperEvents(paper_id);
          if (!result || !result.events || result.events.length === 0) return;

          const events = result.events;

          // Find the last agent_update event to know current state
          const lastAgentEvent = [...events].reverse().find(e => e.event === "agent_update");
          if (lastAgentEvent) {
            const backendAgent = lastAgentEvent.data.agent;
            const frontendId = AGENT_MAP[backendAgent] || backendAgent;
            const progress = lastAgentEvent.data.progress;
            const message = lastAgentEvent.data.message;

            console.log(`>> Poll fired. Events: ${events.length}, lastAgent: ${backendAgent}, frontendId: ${frontendId}`);

            // Update agent cards based on FRONTEND_SEQUENCE position
            const currentIdx = FRONTEND_SEQUENCE.indexOf(frontendId);
            setAgents(prev => prev.map(card => {
              const cardIdx = FRONTEND_SEQUENCE.indexOf(card.id);
              if (cardIdx < 0) return card;
              if (cardIdx < currentIdx) {
                return { ...card, status: "complete" as AgentStatus, progress: 100 };
              } else if (card.id === frontendId) {
                return { ...card, status: "running" as AgentStatus, progress, lastMessage: message };
              } else {
                return { ...card, status: "idle" as AgentStatus, progress: 0, lastMessage: undefined };
              }
            }));

            // Update activity log with only NEW events since last poll
            const newEventCount = events.length;
            if (newEventCount > lastEventCountRef.current) {
              const newEvents = events.slice(lastEventCountRef.current);
              newEvents.forEach(e => {
                if (e.event === "agent_update") {
                  appendLog(e.data.agent, `${AGENT_DISPLAY[e.data.agent] ?? e.data.agent} — ${e.data.message}`, "event");
                }
              });
              lastEventCountRef.current = newEventCount;
            }
          }

          // Check if complete
          const completeEvent = events.find(e => e.event === "complete");
          if (completeEvent) {
            clearInterval(pollInterval);
            pollIntervalRef.current = null;
            // Mark all cards that ran as complete
            setAgents(prev => prev.map(c => {
              const idx = FRONTEND_SEQUENCE.indexOf(c.id);
              return idx >= 0 ? { ...c, status: "complete" as AgentStatus, progress: 100 } : c;
            }));
            appendLog("humanizer", `Paper complete — ${completeEvent.data.message}`, "complete");
            const paper = await api.getPaper(paper_id);
            setCurrentPaper(paper);
            setIsProcessing(false);
            setActivePaperId(null);
            localStorage.removeItem("active_paper_id");
            setMessages(prev => {
              if (prev.some(m => m.content.includes("Paper complete"))) return prev;
              return [...prev, {
                id: Date.now().toString(),
                role: "brain" as const,
                content: `🎉 **Paper complete!** "${paper.name || paper_name}" — ${paper.word_count?.toLocaleString() ?? "?"} words generated.\n\n👉 [View your paper](/output/${paper_id})`,
                timestamp: new Date(),
                agentSource: "Brain",
              }];
            });
            setTimeout(() => setAgents(DEFAULT_AGENTS), 3000);
            return;
          }

          // Check if failed
          const paperStatus = await api.getPaper(paper_id);
          if (paperStatus.status === "failed") {
            clearInterval(pollInterval);
            pollIntervalRef.current = null;
            setIsProcessing(false);
            setActivePaperId(null);
            localStorage.removeItem("active_paper_id");
            setAgents(DEFAULT_AGENTS);
            addMessage({ role: "system", content: `❌ Pipeline failed. Please try again.` });
          }
        } catch (err) {
          console.error(">> Poll error:", err);
        }
      }, 3000);

      pollIntervalRef.current = pollInterval;

    }).catch(e => {
      addMessage({ role: "system", content: `❌ Failed to start research: ${e instanceof Error ? e.message : "Unknown error"}` });
      setIsProcessing(false);
    });
  }, [backendUrl, addMessage, appendLog]);

  return {
    agents,
    messages,
    apiKeys,
    isProcessing,
    connectionStatus,
    sessionId: ws.sessionId,
    lastResult,
    currentPaper,
    activePaperId,
    activityLog,
    sendMessage,
    cancelPaper,
    updateApiKey,
    connectBackend,
    disconnectBackend,
    pushApiKeysToBackend,
  };
}
