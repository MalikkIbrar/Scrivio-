import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Clock, FileText, ChevronRight, Search, Plus, RefreshCw, ExternalLink, StopCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { api } from "@/api/client";
import { toast } from "@/hooks/use-toast";

interface PaperSummary {
  paper_id: string;
  name: string;
  topic: string;
  status: string;
  word_count?: number;
  citation_count: number;
  created_at?: string;
  completed_at?: string;
}

const STATUS_STYLES: Record<string, string> = {
  complete: "bg-green-500/20 text-green-400 border-green-500/40",
  running:  "bg-yellow-500/20 text-yellow-400 border-yellow-500/40",
  queued:   "bg-blue-500/20 text-blue-400 border-blue-500/40",
  failed:   "bg-red-500/20 text-red-400 border-red-500/40",
};

export default function HistoryPage() {
  const navigate = useNavigate();
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.listPapers();
      setPapers(data);
    } catch {
      // backend unreachable — show empty state
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  // Auto-refresh while any paper is running/queued
  useEffect(() => {
    const hasActive = papers.some(p => p.status === "running" || p.status === "queued");
    if (!hasActive) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [papers]);

  const filtered = papers.filter(p =>
    !search ||
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    p.topic.toLowerCase().includes(search.toLowerCase())
  );

  const toggle = (id: string) =>
    setExpanded(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  const fmt = (iso?: string) => iso ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—";

  const duration = (start?: string, end?: string) => {
    if (!start || !end) return "—";
    const ms = new Date(end).getTime() - new Date(start).getTime();
    const m = Math.floor(ms / 60000), s = Math.floor((ms % 60000) / 1000);
    return `${m}m ${s}s`;
  };

  return (
    <div className="max-w-5xl mx-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">Research History</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {papers.length} papers · {papers.filter(p => p.status === "complete").length} complete
            {papers.some(p => p.status === "running") && (
              <span className="text-yellow-400 ml-2">· {papers.filter(p => p.status === "running").length} running</span>
            )}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={load}>
            <RefreshCw className="w-4 h-4 mr-2" /> Refresh
          </Button>
          <Button variant="default" size="sm" onClick={() => navigate("/")}>
            <Plus className="w-4 h-4 mr-2" /> New Research
          </Button>
        </div>
      </div>

      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search papers..."
          className="w-full bg-secondary border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm font-display text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {loading ? (
        <div className="text-center py-12 text-muted-foreground text-sm">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-12">
          <Clock className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">No papers yet</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => navigate("/")}>
            Start Research
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((paper, i) => (
            <motion.div
              key={paper.paper_id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              className={`bg-card border rounded-lg overflow-hidden ${
                paper.status === "running" ? "border-yellow-500/40" : "border-border"
              }`}
            >
              <div
                className="p-5 cursor-pointer hover:bg-muted/30 transition-colors"
                onClick={() => toggle(paper.paper_id)}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                      <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border flex items-center gap-1 ${STATUS_STYLES[paper.status] ?? STATUS_STYLES.failed}`}>
                        {paper.status === "running" && <RefreshCw className="w-3 h-3 animate-spin" />}
                        {paper.status}
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground truncate max-w-[200px]">{paper.paper_id}</span>
                    </div>
                    <h3 className="font-display font-semibold text-sm text-foreground mb-1">{paper.name}</h3>
                    <p className="text-xs text-muted-foreground truncate">{paper.topic}</p>
                    <div className="flex items-center gap-4 mt-2 text-[10px] font-mono text-muted-foreground flex-wrap">
                      <span className="flex items-center gap-1"><Clock className="w-3 h-3" />{fmt(paper.created_at)}</span>
                      {paper.status === "complete" && (
                        <>
                          <span>Duration: {duration(paper.created_at, paper.completed_at)}</span>
                          <span className="flex items-center gap-1"><FileText className="w-3 h-3" />{paper.word_count?.toLocaleString() ?? "?"} words</span>
                          <span>{paper.citation_count} citations</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {paper.status === "complete" && (
                      <a
                        href={`/output/${paper.paper_id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={e => e.stopPropagation()}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-sm border border-border rounded-md hover:bg-muted/50 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> View Paper
                      </a>
                    )}
                    {(paper.status === "running" || paper.status === "queued") && (
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={async e => {
                          e.stopPropagation();
                          try {
                            await api.cancelPaper(paper.paper_id);
                            toast({ title: "Cancelled", description: "Paper generation stopped." });
                            load();
                          } catch (err) {
                            toast({ title: "Cancel failed", description: err instanceof Error ? err.message : "Unknown error", variant: "destructive" });
                          }
                        }}
                      >
                        <StopCircle className="w-3.5 h-3.5 mr-1" /> Cancel
                      </Button>
                    )}
                    <motion.div animate={{ rotate: expanded.has(paper.paper_id) ? 90 : 0 }} transition={{ duration: 0.2 }}>
                      <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    </motion.div>
                  </div>
                </div>
              </div>

              <AnimatePresence>
                {expanded.has(paper.paper_id) && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="border-t border-border bg-muted/20 px-5 py-4"
                  >
                    <p className="text-xs font-mono text-muted-foreground">
                      Paper ID: <span className="text-foreground">{paper.paper_id}</span>
                    </p>
                    <p className="text-xs font-mono text-muted-foreground mt-1">
                      Topic: <span className="text-foreground">{paper.topic}</span>
                    </p>
                    {paper.status === "complete" && (
                      <Button
                        variant="default"
                        size="sm"
                        className="mt-3"
                        onClick={() => navigate(`/output/${paper.paper_id}`)}
                      >
                        Open Full Paper →
                      </Button>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
