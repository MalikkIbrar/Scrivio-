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

const DEFAULT_AGENTS: AgentState[] = [
  { id: "brain", name: "Brain", role: "Orchestrator", status: "idle", description: "Central orchestrator managing all worker agents" },
  { id: "web-searcher", name: "Web Searcher", role: "Research", status: "idle", description: "Crawls academic databases and fetches papers" },
  { id: "pdf-parser", name: "PDF Parser", role: "Extraction", status: "idle", description: "Extracts text, tables, and graphs from PDFs" },
  { id: "rag-retrieval", name: "RAG Retrieval", role: "Retrieval", status: "idle", description: "Queries vectorized PDFs for specific data" },
  { id: "writer", name: "Writer", role: "Drafting", status: "idle", description: "Drafts literature reviews section by section" },
  { id: "data-scientist", name: "Data Scientist", role: "Visualization", status: "idle", description: "Generates graphs from extracted data" },
  { id: "reviewer", name: "Reviewer", role: "Verification", status: "idle", description: "Cross-checks claims and formats citations" },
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
    const STORE_VERSION = "v2"; // bump this to reset stale localStorage
    const saved = localStorage.getItem("research-api-keys");
    const savedVersion = localStorage.getItem("research-api-keys-version");
    if (saved && savedVersion === STORE_VERSION) {
      try {
        const parsed: ApiKeyConfig[] = JSON.parse(saved);
        return DEFAULT_API_KEYS.map(def => {
          const found = parsed.find(p => p.id === def.id);
          if (found) {
            if (def.id === "backend-url" && !found.value) {
              return { ...def, value: DEFAULT_BACKEND_URL, isSet: true };
            }
            return { ...def, value: found.value, isSet: found.isSet };
          }
          return def;
        });
      } catch { return DEFAULT_API_KEYS; }
    }
    // First run or version mismatch — use defaults and save version
    localStorage.setItem("research-api-keys-version", STORE_VERSION);
    return DEFAULT_API_KEYS;
  });
  const [isProcessing, setIsProcessing] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("disconnected");
  const [lastResult, setLastResult] = useState<WsPipelineCompleteMsg["result"] | null>(null);
  const [currentPaper, setCurrentPaper] = useState<PaperResult | null>(null);
  const [activePaperId, setActivePaperId] = useState<string | null>(null);
  const [activityLog, setActivityLog] = useState<Array<{ time: string; agent: string; msg: string; type: "event"|"hint"|"complete"|"error" }>>([]);
  const stopStreamRef = useRef<(() => void) | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastDbStatusRef = useRef<string>("");  // track last seen DB status to avoid duplicate log entries

  const pushLog = useCallback((agent: string, msg: string, type: "event"|"hint"|"complete"|"error" = "hint") => {
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setActivityLog(prev => [...prev.slice(-49), { time, agent, msg, type }]);
  }, []);

  const addMessage = useCallback((msg: Omit<ChatMessage, "id" | "timestamp">) => {
    setMessages(prev => [...prev, { ...msg, id: Date.now().toString() + Math.random(), timestamp: new Date() }]);
  }, []);

  // Auto-connect to backend on mount + reconnect to any active paper
  useEffect(() => {
    api.healthCheck()
      .then(() => setConnectionStatus("connected"))
      .catch(() => setConnectionStatus("disconnected"));

    // Reconnect to any paper that was running when the tab was closed
    const savedPaperId = localStorage.getItem("active_paper_id");
    if (savedPaperId) {
      api.getPaper(savedPaperId).then(paper => {
        if (paper.status === "running" || paper.status === "queued") {
          // Paper still in progress — show it and start polling
          setActivePaperId(savedPaperId);
          setIsProcessing(true);
          lastDbStatusRef.current = paper.status;
          setAgents(prev => prev.map(a => a.id === "brain"
            ? { ...a, status: paper.status === "running" ? "running" : "pending",
                lastMessage: paper.status === "running" ? "Pipeline running..." : "Queued...", progress: 5 }
            : a));
          addMessage({ role: "system", content: `🔄 Reconnected to paper "${paper.name}" — still ${paper.status}.` });
          // Start polling to track completion
          const interval = setInterval(async () => {
            try {
              const p = await api.getPaper(savedPaperId);
              if (p.status === "complete") {
                clearInterval(interval);
                setCurrentPaper(p);
                setIsProcessing(false);
                setActivePaperId(null);
                localStorage.removeItem("active_paper_id");
                setAgents(DEFAULT_AGENTS);
                addMessage({
                  role: "brain",
                  content: `🎉 **Paper complete!** "${p.name}" — ${p.word_count?.toLocaleString()} words.\n\n👉 [View your paper](/output/${savedPaperId})`,
                  agentSource: "Brain",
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

  // ---- WebSocket handlers ----
  const handleAgentStatus = useCallback((msg: WsAgentStatusMsg) => {
    setAgents(prev => prev.map(a =>
      a.id === msg.agentId
        ? { ...a, status: msg.status, lastMessage: msg.message, progress: msg.progress }
        : a
    ));
  }, []);

  const handleChatMessage = useCallback((msg: WsChatMsg) => {
    addMessage({ role: msg.role, content: msg.content, agentSource: msg.agentSource });
    if (msg.role === "brain") setIsProcessing(false);
  }, [addMessage]);

  const handlePipelineComplete = useCallback((msg: WsPipelineCompleteMsg) => {
    setIsProcessing(false);
    setLastResult(msg.result);
    addMessage({
      role: "brain",
      content: `✅ **Pipeline complete!** Generated ${msg.result.sections.length} sections with ${msg.result.citations.length} citations and ${msg.result.graphs.length} graphs.`,
      agentSource: "Brain",
    });
    // Reset agents to idle
    setTimeout(() => setAgents(DEFAULT_AGENTS), 2000);
  }, [addMessage]);

  const handleWsError = useCallback((msg: WsErrorMsg) => {
    if (msg.agentId) {
      setAgents(prev => prev.map(a =>
        a.id === msg.agentId ? { ...a, status: "error" as AgentStatus, lastMessage: msg.message } : a
      ));
    }
    addMessage({ role: "system", content: `❌ **Error**: ${msg.message}` });
    toast({ title: "Pipeline Error", description: msg.message, variant: "destructive" });
  }, [addMessage]);

  const handleConnectionChange = useCallback((s: ConnectionStatus) => {
    setConnectionStatus(s);
    if (s === "connected") {
      addMessage({ role: "system", content: "🟢 Connected to backend. You can now start research sessions." });
    } else if (s === "error") {
      addMessage({ role: "system", content: "🔴 WebSocket connection failed. Check your Backend URL in Settings." });
    }
  }, [addMessage]);

  const ws = useWebSocket({
    onAgentStatus: handleAgentStatus,
    onChatMessage: handleChatMessage,
    onPipelineComplete: handlePipelineComplete,
    onError: handleWsError,
    onConnectionChange: handleConnectionChange,
  });

  // ---- Backend URL tracking ----
  const backendUrl = apiKeys.find(k => k.id === "backend-url")?.value || "";
  const prevBackendUrlRef = useRef(backendUrl);

  // Auto-connect when backend URL changes
  useEffect(() => {
    if (backendUrl && backendUrl !== prevBackendUrlRef.current) {
      researchApi.setBaseUrl(backendUrl);
      ws.connect(backendUrl);
    } else if (!backendUrl && prevBackendUrlRef.current) {
      ws.disconnect();
    }
    prevBackendUrlRef.current = backendUrl;
  }, [backendUrl, ws]);

  // ---- Actions ----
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
      addMessage({ role: "system", content: `🟢 Connected to backend at \`${backendUrl}\`. Ready to generate papers.` });
      toast({ title: "Connected", description: "Successfully connected to backend." });
    } catch (e) {
      setConnectionStatus("error");
      toast({ title: "Connection Failed", description: e instanceof Error ? e.message : "Could not reach backend", variant: "destructive" });
      addMessage({ role: "system", content: `🔴 Cannot reach backend at \`${backendUrl}\`. Ensure your FastAPI server is running.` });
    }
  }, [backendUrl, addMessage]);

  const disconnectBackend = useCallback(() => {
    ws.disconnect();
    setConnectionStatus("disconnected");
    setAgents(DEFAULT_AGENTS);
    addMessage({ role: "system", content: "⚪ Disconnected from backend." });
  }, [ws, addMessage]);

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
    try {
      await api.cancelPaper(activePaperId);
    } catch { /* ignore — paper may have already completed */ }
    if (stopStreamRef.current) { stopStreamRef.current(); stopStreamRef.current = null; }
    if (pollIntervalRef.current) { clearInterval(pollIntervalRef.current); pollIntervalRef.current = null; }
    setIsProcessing(false);
    setActivePaperId(null);
    localStorage.removeItem("active_paper_id");
    setAgents(DEFAULT_AGENTS);
    addMessage({ role: "system", content: "⏹ Research cancelled." });
    toast({ title: "Cancelled", description: "Paper generation stopped." });
  }, [activePaperId, addMessage]);

  const sendMessage = useCallback((content: string, fileIds: string[] = [], graphIds: string[] = []) => {
    const userMsg: ChatMessage = { id: Date.now().toString(), role: "user", content, timestamp: new Date() };
    setMessages(prev => [...prev, userMsg]);
    setIsProcessing(true);

    if (!backendUrl) {
      // Fallback demo mode
      setTimeout(() => {
        addMessage({
          role: "brain",
          content: "⚠️ **Backend not configured.** Set your Backend URL in Settings to connect to your Python research pipeline.\n\nCurrently running in **demo mode** — messages are not processed by real agents.",
          agentSource: "Brain",
        });
        setIsProcessing(false);
      }, 800);
      return;
    }

    // Use the REST API to create a paper and stream progress
    api.createPaper({
      topic: content,
      paper_type: "research_paper",
      citation_style: "apa",
      quality_level: "standard",
      file_ids: fileIds,
      graph_ids: graphIds,
    }).then(({ paper_id, name: paper_name, estimated_minutes }) => {
      const hasUploads = fileIds.length > 0 || graphIds.length > 0;
      addMessage({
        role: "brain",
        content: `✅ **Research started!** "${paper_name}"\nEstimated time: ~${estimated_minutes} minutes.${hasUploads ? `\n\n📎 Analyzing ${fileIds.length} PDF${fileIds.length !== 1 ? "s" : ""}${graphIds.length > 0 ? ` + ${graphIds.length} image${graphIds.length !== 1 ? "s" : ""}` : ""} alongside academic databases.` : "\n\nAgents are now working — watch the pipeline update in real time."}`,
        agentSource: "Brain",
      });

      // Immediately show Brain card as pending/queued
      setActivePaperId(paper_id);
      localStorage.setItem("active_paper_id", paper_id);
      lastDbStatusRef.current = "";
      setActivityLog([]);  // clear log for new paper
      setAgents(prev => prev.map(a =>
        a.id === "brain" ? { ...a, status: "pending", lastMessage: "Queued — waiting for worker...", progress: 0 } : a
      ));

      // Stream SSE progress updates → update agent cards + post chat messages
      const lastAgentRef = { current: "" };
      const stopStream = api.streamPaperStatus(
        paper_id,
        (data) => {
          const agentMap: Record<string, string> = {
            orchestrator: "brain",
            researcher: "web-searcher",
            outline_planner: "rag-retrieval",
            writer: "writer",
            graph_placer: "data-scientist",
            reviewer: "reviewer",
            humanizer: "pdf-parser",
          };
          const agentId = agentMap[data.agent] || data.agent;

          // Mark previous agent complete, new one running
          setAgents(prev => prev.map(a => {
            if (a.id === agentId) return { ...a, status: "running", lastMessage: data.message, progress: data.progress };
            if (a.status === "running" && a.id !== agentId) return { ...a, status: "complete" };
            return a;
          }));

          // Log every SSE event
          pushLog(data.agent, data.message, "event");

          // Post a chat message when a new agent starts (not duplicates)
          if (data.agent !== lastAgentRef.current) {
            lastAgentRef.current = data.agent;
            const agentLabels: Record<string, string> = {
              orchestrator: "🧠 Brain",
              researcher: "🔍 Web Searcher",
              outline_planner: "📋 RAG Retrieval",
              writer: "✍️ Writer",
              graph_placer: "📊 Data Scientist",
              reviewer: "🔬 Reviewer",
              humanizer: "✨ PDF Parser",
            };
            addMessage({
              role: "system",
              content: `**${agentLabels[data.agent] ?? data.agent}** — ${data.message}`,
            });
          }
        },
        (err) => {
          addMessage({ role: "system", content: `❌ Pipeline error: ${err.message}` });
          setIsProcessing(false);
          setAgents(DEFAULT_AGENTS);
        },
        (data) => {
          // Fetch the full paper result and store it
          api.getPaper(paper_id).then(paper => {
            setCurrentPaper(paper);
            addMessage({
              role: "brain",
              content: `🎉 **Paper complete!** "${paper.name || paper_name}" — ${paper.word_count?.toLocaleString() ?? data.message.match(/\d+/)?.[0] ?? "?"} words, ${paper.citations?.length ?? 0} citations.\n\n👉 [View your paper](/output/${paper_id})`,
              agentSource: "Brain",
            });
          }).catch(() => {
            addMessage({
              role: "brain",
              content: `🎉 **Paper complete!** ${data.message}\n\n👉 [View your paper](/output/${paper_id})`,
              agentSource: "Brain",
            });
          });
          setIsProcessing(false);
          setTimeout(() => setAgents(DEFAULT_AGENTS), 2000);
        },
      );

      stopStreamRef.current = stopStream;

      // Poll every 5s — fetch real Redis events + check DB completion
      const hintCounters: Record<string, number> = {}; // kept for compatibility

      const pollInterval = setInterval(async () => {
        pollIntervalRef.current = pollInterval;

        // Fetch real events from Redis and update agent cards
        try {
          const result = await api.getPaperEvents(paper_id);
          const events = result.events;
          const source = (result as { events: typeof events; source?: string }).source;

          // Only use real Redis events for the log — skip DB synthetic (all same timestamp)
          if (events.length > 0 && source === "redis") {
            const agentMap: Record<string, string> = {
              orchestrator: "brain", researcher: "web-searcher",
              outline_planner: "rag-retrieval", writer: "writer",
              graph_placer: "data-scientist", reviewer: "reviewer",
              humanizer: "pdf-parser",
            };
            const agentLabels: Record<string, string> = {
              orchestrator: "Brain", researcher: "Web Searcher",
              outline_planner: "RAG Retrieval", writer: "Writer",
              graph_placer: "Data Scientist", reviewer: "Reviewer",
              humanizer: "PDF Parser",
            };

            // Update agent cards from latest event per agent
            const latestPerAgent: Record<string, typeof events[0]> = {};
            for (const ev of events) {
              if (ev.event === "agent_update") latestPerAgent[ev.data.agent] = ev;
            }
            const sorted = Object.values(latestPerAgent).sort((a, b) => b.data.progress - a.data.progress);
            const activeAgent = sorted[0];
            if (activeAgent) {
              const activeId = agentMap[activeAgent.data.agent] || activeAgent.data.agent;
              setAgents(prev => prev.map(a => {
                const agentKey = Object.keys(agentMap).find(k => agentMap[k] === a.id);
                const ev = agentKey ? latestPerAgent[agentKey] : undefined;
                if (!ev) return a;
                const isActive = a.id === activeId;
                const isDone = ev.data.progress < activeAgent.data.progress;
                if (isActive) return { ...a, status: "running", lastMessage: ev.data.message, progress: ev.data.progress };
                if (isDone) return { ...a, status: "complete", lastMessage: ev.data.message, progress: ev.data.progress };
                return a;
              }));
            }

            // Add only NEW events to the log (deduplicated by count)
            setActivityLog(prev => {
              const existingEventCount = prev.filter(e => e.type === "event").length;
              // Get unique agent transitions (skip duplicate orchestrator events)
              const uniqueEvents = events.filter((ev, i, arr) =>
                ev.event === "agent_update" &&
                (i === 0 || arr[i-1].data.agent !== ev.data.agent)
              );
              const newEvents = uniqueEvents.slice(existingEventCount);
              if (newEvents.length === 0) return prev;
              const now = new Date();
              const entries = newEvents.map((e, i) => {
                // Space entries 1s apart so they don't all show same timestamp
                const t = new Date(now.getTime() - (newEvents.length - 1 - i) * 1000);
                return {
                  time: t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
                  agent: e.data.agent,
                  msg: `${agentLabels[e.data.agent] ?? e.data.agent} — ${e.data.message}`,
                  type: "event" as const,
                };
              });
              return [...prev.slice(-(50 - entries.length)), ...entries];
            });
          }
        } catch { /* ignore */ }

        // Check DB status
        try {
          const paper = await api.getPaper(paper_id);

          if (paper.status === "queued") {
            if (lastDbStatusRef.current !== "queued") {
              lastDbStatusRef.current = "queued";
              pushLog("brain", "Queued — waiting for worker...", "hint");
            }
            setAgents(prev => {
              const anyActive = prev.some(a => a.status === "running" || a.status === "complete");
              if (anyActive) return prev;
              return prev.map(a => a.id === "brain"
                ? { ...a, status: "pending", lastMessage: "Queued — waiting for worker...", progress: 2 }
                : a);
            });
          } else if (paper.status === "running") {
            if (lastDbStatusRef.current !== "running") {
              lastDbStatusRef.current = "running";
              pushLog("brain", "Worker picked up task — pipeline starting...", "event");
            }
            setAgents(prev => {
              const anyRunning = prev.some(a => a.status === "running");
              if (anyRunning) return prev;
              return prev.map(a => a.id === "brain"
                ? { ...a, status: "running", lastMessage: "Pipeline starting...", progress: 5 }
                : a);
            });
          } else if (paper.status === "complete") {
            clearInterval(pollInterval);
            stopStream();
            setCurrentPaper(paper);
            setIsProcessing(false);
            setActivePaperId(null);
            localStorage.removeItem("active_paper_id");
            pushLog("brain", `Paper complete — ${paper.word_count?.toLocaleString()} words`, "complete");
            setTimeout(() => setAgents(DEFAULT_AGENTS), 2000);
            setMessages(prev => {
              const alreadyComplete = prev.some(m => m.content.includes("Paper complete"));
              if (alreadyComplete) return prev;
              return [...prev, {
                id: Date.now().toString(),
                role: "brain" as const,
                content: `🎉 **Paper complete!** "${paper.name || paper_name}" — ${paper.word_count?.toLocaleString() ?? "?"} words, ${paper.citations?.length ?? 0} citations.\n\n👉 [View your paper](/output/${paper_id})`,
                timestamp: new Date(),
                agentSource: "Brain",
              }];
            });
          } else if (paper.status === "failed") {
            clearInterval(pollInterval);
            stopStream();
            setActivePaperId(null);
            localStorage.removeItem("active_paper_id");
            pushLog("brain", "Pipeline failed", "error");
            addMessage({ role: "system", content: `❌ Pipeline failed. Please try again.` });
            setIsProcessing(false);
            setAgents(DEFAULT_AGENTS);
          }
        } catch { /* ignore poll errors */ }
      }, 5_000);
    }).catch(e => {
      addMessage({ role: "system", content: `❌ Failed to start research: ${e instanceof Error ? e.message : "Unknown error"}` });
      setIsProcessing(false);
    });
  }, [backendUrl, addMessage]);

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
