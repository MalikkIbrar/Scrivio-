import { motion } from "framer-motion";
import type { ConnectionStatus } from "@/hooks/useWebSocket";
import { Wifi, WifiOff, Loader2 } from "lucide-react";

const STATUS_MAP: Record<ConnectionStatus, { label: string; dotClass: string; icon: typeof Wifi }> = {
  connected: { label: "Connected", dotClass: "bg-agent-running", icon: Wifi },
  connecting: { label: "Connecting...", dotClass: "bg-agent-pending", icon: Loader2 },
  disconnected: { label: "Disconnected", dotClass: "bg-agent-idle", icon: WifiOff },
  error: { label: "Error", dotClass: "bg-agent-error", icon: WifiOff },
};

export default function ConnectionBadge({ status, sessionId }: { status: ConnectionStatus; sessionId: string | null }) {
  const { label, dotClass, icon: Icon } = STATUS_MAP[status];
  const isConnecting = status === "connecting";

  return (
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-secondary border border-border text-xs font-mono">
      <motion.div
        className={`w-2 h-2 rounded-full ${dotClass}`}
        animate={isConnecting ? { opacity: [1, 0.3, 1] } : {}}
        transition={{ duration: 1, repeat: Infinity }}
      />
      <Icon className={`w-3 h-3 text-muted-foreground ${isConnecting ? "animate-spin" : ""}`} />
      <span className="text-muted-foreground">{label}</span>
      {sessionId && status === "connected" && (
        <span className="text-primary ml-1 truncate max-w-[120px]" title={sessionId}>
          {sessionId.slice(0, 8)}…
        </span>
      )}
    </div>
  );
}
