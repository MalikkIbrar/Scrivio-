import { forwardRef } from "react";
import { motion } from "framer-motion";
import type { AgentState } from "@/hooks/useResearchStore";

const STATUS_STYLES: Record<string, string> = {
  idle: "bg-agent-idle/20 border-agent-idle/40 text-agent-idle",
  running: "bg-agent-running/20 border-agent-running/40 text-agent-running",
  error: "bg-agent-error/20 border-agent-error/40 text-agent-error",
  complete: "bg-agent-complete/20 border-agent-complete/40 text-agent-complete",
  pending: "bg-yellow-500/20 border-yellow-500/40 text-yellow-400",
};

interface AgentCardProps {
  agent: AgentState;
}

const AgentCard = forwardRef<HTMLDivElement, AgentCardProps>(({ agent }, ref) => {
  const isRunning = agent.status === "running";
  const isActive = agent.status === "running" || agent.status === "pending";

  return (
    <motion.div
      ref={ref}
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-lg border p-4 transition-all ${STATUS_STYLES[agent.status] ?? STATUS_STYLES.idle} ${isActive ? "glow-primary" : ""}`}
      role="article"
      aria-label={`Agent: ${agent.name}, Status: ${agent.status}`}
    >
      <div className="flex items-center justify-between mb-2">
        <h3 className="font-display font-semibold text-sm text-foreground">{agent.name}</h3>
        <span 
          className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-full border ${STATUS_STYLES[agent.status]}`}
          aria-live={isRunning ? "polite" : "off"}
        >
          {isRunning && <span className="inline-block w-1.5 h-1.5 rounded-full bg-current mr-1.5 animate-agent-pulse" aria-hidden="true" />}
          {agent.status}
        </span>
      </div>
      <p className="text-xs text-muted-foreground font-mono mb-1">{agent.role}</p>
      {agent.lastMessage && isActive && (
        <motion.p
          key={agent.lastMessage}
          initial={{ opacity: 0, x: -4 }}
          animate={{ opacity: 1, x: 0 }}
          className="text-xs text-foreground/70 font-mono mt-2 truncate"
        >
          → {agent.lastMessage}
        </motion.p>
      )}
      {agent.progress !== undefined && agent.progress > 0 && (
        <div className="mt-3">
          <div className="h-1 bg-muted rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${agent.progress}%` }}
              transition={{ duration: 0.3 }}
              className="h-full bg-current rounded-full"
            />
          </div>
          <p className="text-[10px] font-mono text-muted-foreground mt-1 text-right">
            {agent.progress}%
          </p>
        </div>
      )}
    </motion.div>
  );
});

AgentCard.displayName = "AgentCard";

export default AgentCard;
