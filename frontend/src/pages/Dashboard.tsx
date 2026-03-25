import AgentCard from "@/components/AgentCard";
import ChatPanel from "@/components/ChatPanel";
import ConnectionBadge from "@/components/ConnectionBadge";
import { useResearchStore } from "@/hooks/useResearchStore";
import { Button } from "@/components/ui/button";
import { Plug, Unplug, StopCircle } from "lucide-react";

export default function Dashboard() {
  const { agents, messages, isProcessing, sendMessage, connectionStatus, sessionId, connectBackend, disconnectBackend, cancelPaper } = useResearchStore();

  const runningCount = agents.filter(a => a.status === "running").length;
  const completeCount = agents.filter(a => a.status === "complete").length;

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-4rem)] gap-0">
      {/* Left: Pipeline */}
      <div className="lg:w-[55%] border-r border-border overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-6">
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
        <div className="mb-6">
          <AgentCard agent={agents[0]} />
        </div>

        {/* Worker grid */}
        <h2 className="font-display text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-3">Workers</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {agents.slice(1).map(agent => (
            <AgentCard key={agent.id} agent={agent} />
          ))}
        </div>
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
