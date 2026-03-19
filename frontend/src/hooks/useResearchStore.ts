import { useState, useCallback, useEffect, useRef } from "react";
import { useWebSocket, type ConnectionStatus, type WsAgentStatusMsg, type WsChatMsg, type WsPipelineCompleteMsg, type WsErrorMsg } from "./useWebSocket";
import { researchApi } from "@/lib/researchApi";
import { toast } from "@/hooks/use-toast";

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
  { id: "brain-llm", label: "Brain LLM API Key", description: "Primary LLM for the orchestrator (OpenAI, Anthropic, etc.)", agentGroup: "brain", provider: "OpenAI", value: "", isSet: false },
  { id: "brain-model", label: "Brain Model Name", description: "Model identifier (e.g., gpt-4o, claude-3.5-sonnet)", agentGroup: "brain", provider: "Model", value: "", isSet: false },
  { id: "worker-llm", label: "Worker LLM API Key", description: "LLM for worker agents (can be cheaper model)", agentGroup: "worker", provider: "OpenAI", value: "", isSet: false },
  { id: "worker-model", label: "Worker Model Name", description: "Worker model identifier", agentGroup: "worker", provider: "Model", value: "", isSet: false },
  { id: "embedding", label: "Embedding API Key", description: "For vectorizing document chunks (OpenAI, Cohere)", agentGroup: "worker", provider: "OpenAI", value: "", isSet: false },
  { id: "embedding-model", label: "Embedding Model", description: "Embedding model (e.g., text-embedding-3-small)", agentGroup: "worker", provider: "Model", value: "", isSet: false },
  { id: "qdrant-url", label: "Qdrant URL", description: "Vector database endpoint", agentGroup: "worker", provider: "Qdrant", value: "", isSet: false },
  { id: "qdrant-key", label: "Qdrant API Key", description: "Vector database authentication", agentGroup: "worker", provider: "Qdrant", value: "", isSet: false },
  { id: "e2b-key", label: "E2B API Key", description: "Sandbox for Python code execution", agentGroup: "worker", provider: "E2B", value: "", isSet: false },
  { id: "backend-url", label: "Backend URL", description: "Your Python backend endpoint (FastAPI/Flask)", agentGroup: "brain", provider: "Backend", value: "", isSet: false },
];

export function useResearchStore() {
  const [agents, setAgents] = useState<AgentState[]>(DEFAULT_AGENTS);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: "1", role: "system", content: "Research Agent System initialized. Configure your API keys in Settings, then start a research session.", timestamp: new Date() },
  ]);
  const [apiKeys, setApiKeys] = useState<ApiKeyConfig[]>(() => {
    const saved = localStorage.getItem("research-api-keys");
    if (saved) {
      try { return JSON.parse(saved); } catch { return DEFAULT_API_KEYS; }
    }
    return DEFAULT_API_KEYS;
  });
  const [isProcessing, setIsProcessing] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>("disconnected");
  const [lastResult, setLastResult] = useState<WsPipelineCompleteMsg["result"] | null>(null);

  const addMessage = useCallback((msg: Omit<ChatMessage, "id" | "timestamp">) => {
    setMessages(prev => [...prev, { ...msg, id: Date.now().toString() + Math.random(), timestamp: new Date() }]);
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
      await researchApi.healthCheck();
      ws.connect(backendUrl);
      toast({ title: "Connected", description: "Successfully connected to backend." });
    } catch (e) {
      toast({ title: "Connection Failed", description: e instanceof Error ? e.message : "Could not reach backend", variant: "destructive" });
      addMessage({ role: "system", content: `🔴 Cannot reach backend at \`${backendUrl}\`. Ensure your FastAPI server is running.` });
    }
  }, [backendUrl, ws, addMessage]);

  const disconnectBackend = useCallback(() => {
    ws.disconnect();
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

  const sendMessage = useCallback((content: string) => {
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

    if (ws.status !== "connected") {
      // Try REST fallback: start a session
      researchApi.startResearch(content).then(({ sessionId }) => {
        ws.connect(backendUrl, sessionId);
        addMessage({ role: "system", content: `Session \`${sessionId}\` started. Connecting WebSocket...` });
      }).catch(e => {
        addMessage({ role: "system", content: `❌ Failed to start session: ${e instanceof Error ? e.message : "Unknown error"}` });
        setIsProcessing(false);
      });
      return;
    }

    // Send via WebSocket
    const sent = ws.send({ type: "user_message", content });
    if (!sent) {
      addMessage({ role: "system", content: "❌ Failed to send message. WebSocket not ready." });
      setIsProcessing(false);
    }
  }, [backendUrl, ws, addMessage]);

  return {
    agents,
    messages,
    apiKeys,
    isProcessing,
    connectionStatus,
    sessionId: ws.sessionId,
    lastResult,
    sendMessage,
    updateApiKey,
    connectBackend,
    disconnectBackend,
    pushApiKeysToBackend,
  };
}
