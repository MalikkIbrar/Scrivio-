import { useState, useRef, useEffect } from "react";
import { motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import { Send, Brain, User, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/hooks/useResearchStore";

interface ChatPanelProps {
  messages: ChatMessage[];
  isProcessing: boolean;
  onSend: (msg: string) => void;
}

const ROLE_ICONS = {
  user: User,
  brain: Brain,
  system: Terminal,
};

const ROLE_COLORS = {
  user: "border-accent/30",
  brain: "border-primary/30",
  system: "border-muted-foreground/30",
};

export default function ChatPanel({ messages, isProcessing, onSend }: ChatPanelProps) {
  const [input, setInput] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = () => {
    if (!input.trim() || isProcessing) return;
    onSend(input.trim());
    setInput("");
  };

  return (
    <div className="flex flex-col h-full">
      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((msg) => {
          const Icon = ROLE_ICONS[msg.role];
          return (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex gap-3 ${msg.role === "user" ? "flex-row-reverse" : ""}`}
            >
              <div className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 ${ROLE_COLORS[msg.role]}`}>
                <Icon className="w-4 h-4 text-muted-foreground" />
              </div>
              <div className={`max-w-[80%] rounded-lg px-4 py-3 ${
                msg.role === "user" ? "bg-secondary" : "bg-card border border-border"
              }`}>
                {msg.agentSource && (
                  <span className="text-[10px] font-mono text-primary uppercase tracking-wider mb-1 block">
                    {msg.agentSource}
                  </span>
                )}
                <div className="prose prose-sm prose-invert max-w-none text-sm text-foreground">
                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                </div>
                <span className="text-[10px] text-muted-foreground font-mono mt-2 block">
                  {msg.timestamp.toLocaleTimeString()}
                </span>
              </div>
            </motion.div>
          );
        })}
        {isProcessing && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-3">
            <div className="w-8 h-8 rounded-full border border-primary/30 flex items-center justify-center">
              <Brain className="w-4 h-4 text-primary animate-agent-pulse" />
            </div>
            <div className="bg-card border border-border rounded-lg px-4 py-3">
              <span className="text-[10px] font-mono text-primary uppercase tracking-wider">Brain</span>
              <div className="flex gap-1 mt-2">
                {[0, 1, 2].map(i => (
                  <motion.div
                    key={i}
                    animate={{ opacity: [0.3, 1, 0.3] }}
                    transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}
                    className="w-2 h-2 rounded-full bg-primary"
                  />
                ))}
              </div>
            </div>
          </motion.div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="border-t border-border p-4">
        <div className="flex gap-2">
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleSend()}
            placeholder="Ask the Brain to research something..."
            className="flex-1 bg-secondary border border-border rounded-lg px-4 py-2.5 text-sm font-display text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            disabled={isProcessing}
          />
          <Button onClick={handleSend} disabled={isProcessing || !input.trim()} size="icon" className="shrink-0">
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
