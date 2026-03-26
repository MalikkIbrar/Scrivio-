import { useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import AgentCard from "@/components/AgentCard";
import ChatPanel from "@/components/ChatPanel";
import ConnectionBadge from "@/components/ConnectionBadge";
import { useResearchStore } from "@/hooks/useResearchStore";
import { Button } from "@/components/ui/button";
import { Plug, Unplug, StopCircle, Activity } from "lucide-react";

const AGENT_DISPLAY: Record<string, string> = {
  orchestrator: "Brain",
  researcher: "Web Searcher",
  outline_planner: "RAG Retrieval",
  writer: "Writer",
  graph_placer: "Data Scientist",
  reviewer: "Reviewer",
  humanizer: "PDF Parser",
  brain: "Brain",
  "web-searcher": "Web Searcher",
  "rag-retrieval": "RAG Retrieval",
  "data-scientist": "Data Scientist",
  "pdf-parser": "PDF Parser",
};

const LOG_COLORS: Record<string, string> = {
  event:    "text-primary",
  hint:     "text-muted-foreground",
  complete: "text-green-400",
  error:    "text-red-400",
};

const LOG_ICONS: Record<string, string> = {
  event:    "▶",
  hint:     "·",
  complete: "✓",
  error:    "✗",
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
      {/* Left: Pipeline + Activity Log */}
      <div className="lg:w-[55%] border-r border-border overflow-y-auto p-6 flex flex-col gap-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-foreground">Agent Pipeline</h1>
            <p className="text-sm text-muted-foreground font-mono mt-1">
              {runningCount > 0 ? `${runningCount} agent(s) running` : completeCount > 0 ? `${completeCount} complete` : "All agents idle"}
            </p>
          </div>
          <div className="flex items-center gap-2">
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

        {/* Live Activity Log */}
        <AnimatePresence>
          {(isProcessing || activityLog.length > 0) && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="bg-card border border-border rounded-lg overflow-hidden"
            >
              <div className="flex items-center gap-2 px-4 py-3 border-b border-border bg-muted/30">
                <Activity className="w-3.5 h-3.5 text-primary" />
                <span className="text-xs font-mono font-semibold text-foreground uppercase tracking-wider">Live Activity</span>
                {isProcessing && (
                  <span className="ml-auto flex gap-1">
                    {[0,1,2].map(i => (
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
              <div className="h-48 overflow-y-auto p-3 space-y-1 font-mono text-[11px]">
                {activityLog.length === 0 ? (
                  <p className="text-muted-foreground">Waiting for pipeline to start...</p>
                ) : (
                  activityLog
                    .filter((entry, i, arr) => {
                      // Deduplicate: skip hint if same agent+msg as previous entry
                      if (entry.type !== "hint") return true;
                      const prev = arr[i - 1];
                      return !prev || prev.agent !== entry.agent || prev.msg !== entry.msg;
                    })
                    .map((entry, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, x: -4 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="flex items-start gap-2"
                    >
                      <span className="text-muted-foreground shrink-0 w-16">{entry.time}</span>
                      <span className={`shrink-0 ${LOG_COLORS[entry.type]}`}>{LOG_ICONS[entry.type]}</span>
                      <span className="text-primary/80 shrink-0 w-24 truncate font-semibold">{AGENT_DISPLAY[entry.agent] ?? entry.agent}</span>
                      <span className={LOG_COLORS[entry.type]}>{entry.msg}</span>
                    </motion.div>
                  ))
                )}
                <div ref={logEndRef} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Right: Chat */}
      <div className="lg:w-[45%] flex flex-col">
        <div className="px-6 py-4 border-b border-border">
          <h2 className="font-display font-semibold text-foreground">Brain Chat</h2>
          <p className="text-xs text-muted-foreground font-mono">
            {connectionStatus === "connected" ? "Live — connected to backend" : "Demo mode — set Backend URL in Settings"}
          </p>
        </div>
        <div className="flex-1 overflow-hidden">
          <ChatPanel messages={messages} isProcessing={isProcessing} onSend={(msg, fileIds, graphIds) => sendMessage(msg, fileIds, graphIds)} />
        </div>
      </div>
    </div>
  );
}
