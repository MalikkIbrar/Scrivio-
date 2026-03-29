import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import ReactMarkdown from "react-markdown";
import { Send, Brain, User, Terminal, Paperclip, X, FileText, Image } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChatMessage } from "@/hooks/useResearchStore";
import { api } from "@/api/client";
import { toast } from "@/hooks/use-toast";

interface AttachedFile {
  file_id: string;
  filename: string;
  file_type: "pdf" | "graph";
  chunks_count: number;
}

interface ChatPanelProps {
  messages: ChatMessage[];
  isProcessing: boolean;
  onSend: (msg: string, fileIds?: string[], graphIds?: string[]) => void;
}

const ROLE_ICONS = { user: User, brain: Brain, system: Terminal };
const ROLE_COLORS = {
  user: "border-accent/30",
  brain: "border-primary/30",
  system: "border-muted-foreground/30",
};

export default function ChatPanel({ messages, isProcessing, onSend }: ChatPanelProps) {
  const [input, setInput] = useState("");
  const [attachedFiles, setAttachedFiles] = useState<AttachedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Auto-resize textarea as content grows
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 200)}px`;
  }, [input]);

  const handleSend = () => {
    if (!input.trim() || isProcessing) return;
    const fileIds = attachedFiles.filter(f => f.file_type === "pdf").map(f => f.file_id);
    const graphIds = attachedFiles.filter(f => f.file_type === "graph").map(f => f.file_id);
    onSend(input.trim(), fileIds, graphIds);
    setInput("");
    setAttachedFiles([]);
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  // Enter sends, Shift+Enter adds a new line
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const uploadFiles = async (files: FileList, type: "pdf" | "graph") => {
    if (!files.length) return;
    setUploading(true);
    try {
      const results = type === "pdf"
        ? await api.uploadFiles(files)
        : await api.uploadGraphs(files);
      setAttachedFiles(prev => [
        ...prev,
        ...results.map(r => ({ file_id: r.file_id, filename: r.filename, file_type: type, chunks_count: r.chunks_count })),
      ]);
      toast({
        title: `${results.length} file${results.length > 1 ? "s" : ""} attached`,
        description: type === "pdf"
          ? `Extracted ${results.reduce((s, r) => s + r.chunks_count, 0)} text chunks`
          : "Images ready for figure placement",
      });
    } catch (e) {
      toast({ title: "Upload failed", description: e instanceof Error ? e.message : "Unknown error", variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const removeFile = (id: string) => setAttachedFiles(prev => prev.filter(f => f.file_id !== id));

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
                  <ReactMarkdown
                    components={{
                      a: ({ href, children }) => (
                        <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline">
                          {children}
                        </a>
                      ),
                    }}
                  >{msg.content}</ReactMarkdown>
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
            <div className="w-8 h-8 rounded-full border border-primary/30 flex items-center justify-center shrink-0">
              <Brain className="w-4 h-4 text-primary animate-agent-pulse" />
            </div>
            <div className="bg-card border border-border rounded-lg px-4 py-3 flex-1">
              <span className="text-[10px] font-mono text-primary uppercase tracking-wider">Brain</span>
              <div className="flex items-center gap-2 mt-2">
                <div className="flex gap-1">
                  {[0, 1, 2].map(i => (
                    <motion.div
                      key={i}
                      animate={{ opacity: [0.3, 1, 0.3] }}
                      transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}
                      className="w-2 h-2 rounded-full bg-primary"
                    />
                  ))}
                </div>
                <span className="text-xs text-muted-foreground font-mono">Pipeline running — see agent cards for live progress</span>
              </div>
            </div>
          </motion.div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Attached file chips */}
      <AnimatePresence>
        {attachedFiles.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="px-4 pb-2 flex flex-wrap gap-2"
          >
            {attachedFiles.map(f => (
              <div key={f.file_id} className="flex items-center gap-1.5 bg-primary/10 border border-primary/30 rounded-full px-3 py-1 text-xs text-primary">
                {f.file_type === "pdf" ? <FileText className="w-3 h-3" /> : <Image className="w-3 h-3" />}
                <span className="max-w-[120px] truncate">{f.filename}</span>
                {f.file_type === "pdf" && <span className="text-primary/60">·{f.chunks_count}c</span>}
                <button onClick={() => removeFile(f.file_id)} className="ml-1 hover:text-destructive">
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Input area */}
      <div className="border-t border-border p-4">
        <input ref={pdfInputRef} type="file" accept=".pdf" multiple className="hidden"
          onChange={e => e.target.files && uploadFiles(e.target.files, "pdf")} />
        <input ref={imgInputRef} type="file" accept="image/png,image/jpeg,image/svg+xml" multiple className="hidden"
          onChange={e => e.target.files && uploadFiles(e.target.files, "graph")} />

        <div className="flex gap-2 items-end">
          {/* Attach buttons */}
          <div className="flex gap-1 shrink-0 pb-0.5">
            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-foreground"
              onClick={() => pdfInputRef.current?.click()} disabled={isProcessing || uploading} title="Attach PDF">
              <Paperclip className={`w-4 h-4 ${uploading ? "animate-bounce" : ""}`} />
            </Button>
            <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-foreground"
              onClick={() => imgInputRef.current?.click()} disabled={isProcessing || uploading} title="Attach image">
              <Image className="w-4 h-4" />
            </Button>
          </div>

          {/* Auto-expanding textarea */}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              attachedFiles.length > 0
                ? `Research topic for ${attachedFiles.length} file${attachedFiles.length > 1 ? "s" : ""}... (Shift+Enter for new line)`
                : "Ask the Brain to research something... (Shift+Enter for new line)"
            }
            rows={1}
            disabled={isProcessing}
            className="flex-1 bg-secondary border border-border rounded-lg px-4 py-2.5 text-sm font-display text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none overflow-hidden leading-relaxed"
            style={{ minHeight: "42px", maxHeight: "200px" }}
          />

          <Button onClick={handleSend} disabled={isProcessing || !input.trim()} size="icon" className="shrink-0 self-end">
            <Send className="w-4 h-4" />
          </Button>
        </div>

        {attachedFiles.length > 0 && (
          <p className="text-[10px] text-muted-foreground mt-2 font-mono">
            {attachedFiles.filter(f => f.file_type === "pdf").length} PDF{attachedFiles.filter(f => f.file_type === "pdf").length !== 1 ? "s" : ""} ·{" "}
            {attachedFiles.filter(f => f.file_type === "graph").length} image{attachedFiles.filter(f => f.file_type === "graph").length !== 1 ? "s" : ""} attached — agents will analyze these first
          </p>
        )}
      </div>
    </div>
  );
}
