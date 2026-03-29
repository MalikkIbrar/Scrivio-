import { useRef, useEffect } from "react";
import { motion } from "framer-motion";
import AgentCard from "@/components/AgentCard";
import ChatPanel from "@/components/ChatPanel";
import ConnectionBadge from "@/components/ConnectionBadge";
import { useResearchStore } from "@/hooks/useResearchStore";
import { Button } from "@/components/ui/button";
import { Plug, Unplug, StopCircle, Activity } from "lucide-react";

const AGENT_DISPLAY: Record<string, string> = {
  orchestrator: "Brain", researcher: "Web Searcher",
  outline_planner: "RAG Retrieval", writer: "Writer",
  graph_placer: "Data Scientist", reviewer: "Reviewer",
  humanizer: "PDF Parser", brain: "Brain",
  "web-searcher": "Web Searcher", "rag-retrieval": "RAG Retrieval",
  "data-scientist": "Data Scientist", "pdf-parser": "PDF Parser",
};

const LOG_COLORS: Record<string, string> = {
  event: "text-primary", hint: "text-muted-foreground",
  complete: "text-green-400", error: "text-red-400",
};
const LOG_ICONS: Record<string, string> = {
  event: "▶", hint: "·", complete: "✓", error: "✗",
};

export default function Dashboard() {
  const { agents, messages, isProcessing, sendMessage, connectionStatus, sessionId,
    connectBackend, disconnectBackend, cancelPaper, activityLog } = useResearchStore();

  const logEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activityLog]);

  const runningCount = agents.filter(a => a.status === "running").length;
  const completeCount = agents.filter(a => a.status === "complete").length;

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-4rem)] gap-0">

      {/* ── Left: Pipeline + Activity Log ─────────────────────────────── */}
      <div className="lg:w-[55%] border-r border-border flex flex-col h-full overflow-hidden">

        {/* Scrollable top section: header + agent cards */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 min-h-0">

          {/* Header */}
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold text-foreground">Agent Pipeline</h1>
              <p className="text-sm text-muted-foreground font-mono mt-1">
                {runningCount > 0 ? `${runningCount} agent(s) running`
                  : completeCount > 0 ? `${completeCount} complete`
                  : "All agents idle"}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <ConnectionBadge status={connectionStatus} sessionId={sessionId} />
              {isProcessing && (
                <Button variant="destructive" size="sm" onClick={cancelPaper}>
                  <StopCircle className="w-3.5 h-3.5 mr-1" /> Cancel
                </Button>
              )}
              {connectionStatus === "connected" ? (
                <Button variant="outline" size="sm" onClick={disconnectBackend}>
                  <Unplug className="w-3.5 h-3.5 mr-1" /> Disconnect
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={connectBackend}>
                  <Plug className="w-3.5 h-3.5 mr-1" /> Connect
                </Button>
              )}
            </div>
          </div>

          {/* Brain card */}
          <AgentCard agent={agents[0]} />

          {/* Worker grid */}
          <div>
            <h2 className="font-display text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">Workers</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {agents.slice(1).map(agent => (
                <AgentCard key={agent.id} agent={agent} />
              ))}
            </div>
          </div>

        </div>{/* end scrollable */}

        {/* Live Activity Log — fixed 160px, pinned to bottom, always rendered when active */}
        {(isProcessing || activityLog.length > 0) && (
          <div className="border-t border-border bg-card flex-shrink-0">
            <div className="flex items-center gap-2 px-4 py-2 bg-muted/30">
              <Activity className="w-3.5 h-3.5 text-primary" />
              <span className="text-xs font-mono font-semibold text-foreground uppercase tracking-wider">Live Activity</span>
              {isProcessing && (
                <span className="ml-auto flex gap-1">
                  {[0, 1, 2].map(i => (
                    <motion.span
                      key={i}
                      animate={{ opacity: [0.3, 1, 0.3] }}
                      transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}
                      className="w-1.5 h-1.5 rounded-full bg-primary inline-block"
                    />
                  ))}
                </span>
              )}
            </div>
            <div className="h-40 overflow-y-auto px-3 py-2 space-y-0.5 font-mono text-[11px]">
              {activityLog.length === 0 ? (
                <p className="text-muted-foreground py-1">Waiting for first agent event...</p>
              ) : (
                activityLog.map((entry, i) => (
                  <div key={i} className="flex items-baseline gap-2 leading-5">
                    <span className="text-muted-foreground shrink-0 tabular-nums">{entry.time}</span>
                    <span className={`shrink-0 ${LOG_COLORS[entry.type]}`}>{LOG_ICONS[entry.type]}</span>
                    <span className="text-primary/70 shrink-0 w-20 truncate">{AGENT_DISPLAY[entry.agent] ?? entry.agent}</span>
                    <span className={`${LOG_COLORS[entry.type]} truncate`}>{entry.msg}</span>
                  </div>
                ))
              )}
              <div ref={logEndRef} />
            </div>
          </div>
        )}

      </div>{/* end left column */}

      {/* ── Right: Brain Chat ──────────────────────────────────────────── */}
      <div className="lg:w-[45%] flex flex-col h-full">
        <div className="px-6 py-4 border-b border-border shrink-0">
          <h2 className="font-display font-semibold text-foreground">Brain Chat</h2>
          <p className="text-xs text-muted-foreground font-mono">
            {connectionStatus === "connected"
              ? "Live — connected to backend"
              : "Demo mode — set Backend URL in Settings"}
          </p>
        </div>
        <div className="flex-1 overflow-hidden min-h-0">
          <ChatPanel
            messages={messages}
            isProcessing={isProcessing}
            onSend={(msg, fileIds, graphIds) => sendMessage(msg, fileIds, graphIds)}
          />
        </div>
      </div>

    </div>
  );
}
