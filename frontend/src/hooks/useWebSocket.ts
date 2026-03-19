import { useRef, useCallback, useState, useEffect } from "react";
import type { AgentStatus } from "@/hooks/useResearchStore";

// ---- WebSocket message types (must match FastAPI backend) ----

export interface WsAgentStatusMsg {
  type: "agent_status";
  agentId: string;
  status: AgentStatus;
  message?: string;
  progress?: number;
}

export interface WsChatMsg {
  type: "chat_message";
  role: "brain" | "system";
  content: string;
  agentSource?: string;
}

export interface WsPipelineCompleteMsg {
  type: "pipeline_complete";
  result: {
    sections: { title: string; content: string }[];
    citations: { id: string; text: string; source: string; page?: number }[];
    graphs: string[];
  };
}

export interface WsErrorMsg {
  type: "error";
  message: string;
  agentId?: string;
}

export interface WsSessionStartedMsg {
  type: "session_started";
  sessionId: string;
}

export type WsIncoming =
  | WsAgentStatusMsg
  | WsChatMsg
  | WsPipelineCompleteMsg
  | WsErrorMsg
  | WsSessionStartedMsg;

export interface WsOutgoingUserMsg {
  type: "user_message";
  content: string;
}

export interface WsOutgoingSettingsMsg {
  type: "update_settings";
  settings: Record<string, string>;
}

export type WsOutgoing = WsOutgoingUserMsg | WsOutgoingSettingsMsg;

// ---- Connection states ----
export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";

interface UseWebSocketOptions {
  onAgentStatus?: (msg: WsAgentStatusMsg) => void;
  onChatMessage?: (msg: WsChatMsg) => void;
  onPipelineComplete?: (msg: WsPipelineCompleteMsg) => void;
  onError?: (msg: WsErrorMsg) => void;
  onSessionStarted?: (msg: WsSessionStartedMsg) => void;
  onConnectionChange?: (status: ConnectionStatus) => void;
}

const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY = 1000; // ms, exponential backoff

export function useWebSocket(options: UseWebSocketOptions = {}) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const updateStatus = useCallback((s: ConnectionStatus) => {
    setStatus(s);
    optionsRef.current.onConnectionChange?.(s);
  }, []);

  const disconnect = useCallback(() => {
    clearTimeout(reconnectTimerRef.current);
    reconnectAttemptRef.current = MAX_RECONNECT_ATTEMPTS; // prevent auto-reconnect
    if (wsRef.current) {
      wsRef.current.close(1000, "User disconnect");
      wsRef.current = null;
    }
    updateStatus("disconnected");
    setSessionId(null);
  }, [updateStatus]);

  const connect = useCallback((backendUrl: string, existingSessionId?: string) => {
    // Close existing connection
    if (wsRef.current) {
      wsRef.current.close(1000, "Reconnecting");
      wsRef.current = null;
    }

    reconnectAttemptRef.current = 0;

    const doConnect = () => {
      updateStatus("connecting");

      // Convert HTTP URL to WS URL
      const wsUrl = backendUrl
        .replace(/^http:/, "ws:")
        .replace(/^https:/, "wss:")
        .replace(/\/$/, "");

      const path = existingSessionId
        ? `${wsUrl}/ws/session/${existingSessionId}`
        : `${wsUrl}/ws/session/new`;

      try {
        const ws = new WebSocket(path);
        wsRef.current = ws;

        ws.onopen = () => {
          reconnectAttemptRef.current = 0;
          updateStatus("connected");
        };

        ws.onmessage = (event) => {
          try {
            const msg: WsIncoming = JSON.parse(event.data);
            switch (msg.type) {
              case "agent_status":
                optionsRef.current.onAgentStatus?.(msg);
                break;
              case "chat_message":
                optionsRef.current.onChatMessage?.(msg);
                break;
              case "pipeline_complete":
                optionsRef.current.onPipelineComplete?.(msg);
                break;
              case "error":
                optionsRef.current.onError?.(msg);
                break;
              case "session_started":
                setSessionId(msg.sessionId);
                optionsRef.current.onSessionStarted?.(msg);
                break;
            }
          } catch (e) {
            console.error("[WS] Failed to parse message:", e);
          }
        };

        ws.onclose = (event) => {
          wsRef.current = null;
          if (event.code !== 1000 && reconnectAttemptRef.current < MAX_RECONNECT_ATTEMPTS) {
            const delay = RECONNECT_BASE_DELAY * Math.pow(2, reconnectAttemptRef.current);
            reconnectAttemptRef.current++;
            updateStatus("connecting");
            console.log(`[WS] Reconnecting in ${delay}ms (attempt ${reconnectAttemptRef.current})`);
            reconnectTimerRef.current = setTimeout(doConnect, delay);
          } else {
            updateStatus("disconnected");
          }
        };

        ws.onerror = () => {
          updateStatus("error");
        };
      } catch (e) {
        console.error("[WS] Connection error:", e);
        updateStatus("error");
      }
    };

    doConnect();
  }, [updateStatus]);

  const send = useCallback((msg: WsOutgoing) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
      return true;
    }
    console.warn("[WS] Cannot send, socket not open. Status:", wsRef.current?.readyState);
    return false;
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close(1000, "Unmount");
      }
    };
  }, []);

  return { connect, disconnect, send, status, sessionId };
}
