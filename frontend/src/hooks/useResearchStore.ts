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

  const addMessage = useCallback((msg: Omit<ChatMessage, "id" | "timestamp">) => {
    setMessages(prev => [...prev, { ...msg, id: Date.now().toString() + Math.random(), timestamp: new Date() }]);
  }, []);

  // Auto-connect to backend on mount
  useEffect(() => {
    api.healthCheck()
      .then(() => setConnectionStatus("connected"))
      .catch(() => setConnectionStatus("disconnected"));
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

      // Stream SSE progress updates → update agent cards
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
          setAgents(prev => prev.map(a =>
            a.id === agentId
              ? { ...a, status: "running", lastMessage: data.message, progress: data.progress }
              : a
          ));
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

      // Polling fallback — every 12s check DB status in case SSE drops
      // Also drives the agent card sequence so the UI always shows progress
      const AGENT_SEQUENCE = [
        { id: "brain",          label: "Setting up...",                  pct: 5  },
        { id: "web-searcher",   label: "Searching academic databases...", pct: 20 },
        { id: "rag-retrieval",  label: "Planning paper structure...",     pct: 35 },
        { id: "writer",         label: "Writing paper sections...",       pct: 55 },
        { id: "data-scientist", label: "Placing figures...",              pct: 70 },
        { id: "reviewer",       label: "Reviewing quality...",            pct: 80 },
        { id: "pdf-parser",     label: "Finalizing paper...",             pct: 92 },
      ];
      let seqIdx = 0;
      const pollInterval = setInterval(async () => {
        // Advance the visual agent sequence regardless of SSE
        if (seqIdx < AGENT_SEQUENCE.length) {
          const step = AGENT_SEQUENCE[seqIdx];
          setAgents(prev => prev.map(a =>
            a.id === step.id
              ? { ...a, status: "running", lastMessage: step.label, progress: step.pct }
              : a.status === "running" && seqIdx > 0 && a.id === AGENT_SEQUENCE[seqIdx - 1]?.id
                ? { ...a, status: "complete" }
                : a
          ));
          seqIdx++;
        }

        // Check DB for completion
        try {
          const paper = await api.getPaper(paper_id);
          if (paper.status === "complete") {
            clearInterval(pollInterval);
            stopStream();
            setCurrentPaper(paper);
            setIsProcessing(false);
            setTimeout(() => setAgents(DEFAULT_AGENTS), 2000);
            // Only add completion message if not already added by SSE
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
            addMessage({ role: "system", content: `❌ Pipeline failed. Please try again.` });
            setIsProcessing(false);
            setAgents(DEFAULT_AGENTS);
          }
        } catch { /* ignore poll errors */ }
      }, 12_000);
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
    sendMessage,
    updateApiKey,
    connectBackend,
    disconnectBackend,
    pushApiKeysToBackend,
  };
}
