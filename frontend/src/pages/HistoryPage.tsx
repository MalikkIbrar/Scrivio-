import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Clock, FileText, ChevronRight, ChevronDown, Trash2, Search, BarChart3, 
  Play, ExternalLink, Edit2, Plus, RefreshCw, Copy, Check
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "react-router-dom";
import { toast } from "@/components/ui/sonner";

interface Paper {
  id: string;
  title: string;
  authors: string[];
  year: number;
  source: string;
  downloadUrl?: string;
}

interface ResearchSession {
  id: string;
  query: string;
  startedAt: Date;
  completedAt?: Date;
  status: "completed" | "running" | "failed";
  sectionsCount: number;
  citationsCount: number;
  graphsCount: number;
  papers: Paper[];
}

const DEMO_SESSIONS: ResearchSession[] = [
  {
    id: "sess-001",
    query: "Impact of transformer architectures on NLP benchmarks since 2020",
    startedAt: new Date("2024-03-01T10:30:00"),
    completedAt: new Date("2024-03-01T10:45:00"),
    status: "completed",
    sectionsCount: 5,
    citationsCount: 23,
    graphsCount: 3,
    papers: [
      { id: "p1", title: "Attention Is All You Need", authors: ["Vaswani, A.", "Shazeer, N."], year: 2017, source: "arXiv:1706.03762", downloadUrl: "https://arxiv.org/abs/1706.03762" },
      { id: "p2", title: "BERT: Pre-training of Deep Bidirectional Transformers", authors: ["Devlin, J.", "Chang, M."], year: 2019, source: "arXiv:1810.04805", downloadUrl: "https://arxiv.org/abs/1810.04805" },
      { id: "p3", title: "Language Models are Few-Shot Learners", authors: ["Brown, T.", "Mann, B."], year: 2020, source: "arXiv:2005.14165", downloadUrl: "https://arxiv.org/abs/2005.14165" },
    ],
  },
  {
    id: "sess-002",
    query: "RAG vs fine-tuning for domain-specific knowledge: a comparative analysis",
    startedAt: new Date("2024-03-02T14:00:00"),
    completedAt: new Date("2024-03-02T14:22:00"),
    status: "completed",
    sectionsCount: 4,
    citationsCount: 15,
    graphsCount: 2,
    papers: [
      { id: "p4", title: "Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks", authors: ["Lewis, P.", "Perez, E."], year: 2020, source: "arXiv:2005.11401", downloadUrl: "https://arxiv.org/abs/2005.11401" },
      { id: "p5", title: "Chain-of-Thought Prompting Elicits Reasoning", authors: ["Wei, J.", "Wang, X."], year: 2022, source: "arXiv:2201.11903", downloadUrl: "https://arxiv.org/abs/2201.11903" },
    ],
  },
  {
    id: "sess-003",
    query: "Multi-agent systems for automated scientific research workflows",
    startedAt: new Date("2024-03-05T09:15:00"),
    status: "running",
    sectionsCount: 0,
    citationsCount: 0,
    graphsCount: 0,
    papers: [
      { id: "p6", title: "AutoGPT: Autonomous GPT-4", authors: ["Richards, T."], year: 2023, source: "GitHub" },
    ],
  },
];

const STATUS_STYLES: Record<string, string> = {
  completed: "bg-agent-complete/20 text-agent-complete border-agent-complete/40",
  running: "bg-agent-running/20 text-agent-running border-agent-running/40",
  failed: "bg-agent-error/20 text-agent-error border-agent-error/40",
};

export default function HistoryPage() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<ResearchSession[]>(DEMO_SESSIONS);
  const [search, setSearch] = useState("");
  const [expandedSessions, setExpandedSessions] = useState<Set<string>>(new Set(["sess-003"])); // Running sessions expanded by default
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const filtered = sessions.filter(s =>
    !search || s.query.toLowerCase().includes(search.toLowerCase()) ||
    s.papers.some(p => p.title.toLowerCase().includes(search.toLowerCase()))
  );

  const removeSession = (id: string) => {
    setSessions(prev => prev.filter(s => s.id !== id));
  };

  const toggleExpand = (id: string) => {
    setExpandedSessions(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const formatDuration = (start: Date, end?: Date) => {
    if (!end) return "—";
    const diffMs = end.getTime() - start.getTime();
    const mins = Math.floor(diffMs / 60000);
    const secs = Math.floor((diffMs % 60000) / 1000);
    return `${mins}m ${secs}s`;
  };

  const openPaper = (url?: string) => {
    if (url) {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const copyUrl = (url: string, paperId: string) => {
    navigator.clipboard.writeText(url);
    setCopiedUrl(paperId);
    toast.success("URL copied to clipboard");
    setTimeout(() => setCopiedUrl(null), 2000);
  };

  const totalPapers = sessions.reduce((acc, s) => acc + s.papers.length, 0);
  const runningCount = sessions.filter(s => s.status === "running").length;

  return (
    <div className="max-w-5xl mx-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground">Research History</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {sessions.length} sessions · {totalPapers} papers found
            {runningCount > 0 && (
              <span className="text-agent-running ml-2">· {runningCount} running</span>
            )}
          </p>
        </div>
        <Button variant="default" size="sm" onClick={() => navigate("/")}>
          <Plus className="w-4 h-4 mr-2" /> New Research
        </Button>
      </div>

      {/* Search */}
      <div className="relative mb-6">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search sessions or papers..."
          className="w-full bg-secondary border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm font-display text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
      </div>

      {/* Sessions List */}
      <div className="space-y-4">
        {filtered.map((session, i) => {
          const isExpanded = expandedSessions.has(session.id);
          
          return (
            <motion.div
              key={session.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className={`bg-card border rounded-lg overflow-hidden transition-colors ${
                session.status === "running" ? "border-agent-running/50" : "border-border"
              }`}
            >
              {/* Session Header */}
              <div 
                className="p-5 cursor-pointer hover:bg-muted/30 transition-colors"
                onClick={() => toggleExpand(session.id)}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-2">
                      <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border flex items-center gap-1 ${STATUS_STYLES[session.status]}`}>
                        {session.status === "running" && (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        )}
                        {session.status}
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {session.id}
                      </span>
                    </div>
                    <h3 className="font-display font-semibold text-sm text-foreground mb-2">
                      {session.query}
                    </h3>

                    {/* Stats */}
                    <div className="flex items-center gap-4 text-[10px] font-mono text-muted-foreground flex-wrap">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {session.startedAt.toLocaleDateString()} {session.startedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <span>Duration: {formatDuration(session.startedAt, session.completedAt)}</span>
                      <span className="flex items-center gap-1 text-primary">
                        <FileText className="w-3 h-3" />
                        {session.papers.length} papers
                      </span>
                      {session.status === "completed" && (
                        <>
                          <span>{session.sectionsCount} sections</span>
                          <span>{session.citationsCount} citations</span>
                          <span className="flex items-center gap-1">
                            <BarChart3 className="w-3 h-3" />
                            {session.graphsCount} graphs
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {session.status === "completed" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={e => { e.stopPropagation(); navigate(`/output/${session.id}`); }}
                      >
                        View Output
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={e => { e.stopPropagation(); removeSession(session.id); }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                    <motion.div
                      animate={{ rotate: isExpanded ? 90 : 0 }}
                      transition={{ duration: 0.2 }}
                    >
                      <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    </motion.div>
                  </div>
                </div>
              </div>

              {/* Papers List (Expandable) */}
              <AnimatePresence>
                {isExpanded && session.papers.length > 0 && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.2 }}
                    className="border-t border-border bg-muted/20"
                  >
                    <div className="p-4">
                      <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-2">
                        <FileText className="w-3.5 h-3.5" />
                        Papers Found ({session.papers.length})
                      </div>
                      <div className="space-y-2">
                        {session.papers.map(paper => (
                          <div
                            key={paper.id}
                            className="flex items-center justify-between gap-3 p-3 bg-card rounded-md border border-border hover:border-primary/30 transition-colors group"
                          >
                            <div className="flex-1 min-w-0">
                              <h4 
                                className={`font-display text-sm text-foreground truncate ${paper.downloadUrl ? "cursor-pointer hover:text-primary" : ""}`}
                                onClick={() => openPaper(paper.downloadUrl)}
                                title={paper.downloadUrl ? "Click to open" : undefined}
                              >
                                {paper.title}
                              </h4>
                              <p className="text-[10px] font-mono text-muted-foreground">
                                {paper.authors.slice(0, 2).join(", ")}{paper.authors.length > 2 ? " et al." : ""} · {paper.year} · {paper.source}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {paper.downloadUrl && (
                                <>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity"
                                    onClick={() => copyUrl(paper.downloadUrl!, paper.id)}
                                    title="Copy URL"
                                  >
                                    {copiedUrl === paper.id ? (
                                      <Check className="w-3.5 h-3.5 text-primary" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="h-7 w-7"
                                    onClick={() => openPaper(paper.downloadUrl)}
                                    title="Open in new tab"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          );
        })}

        {filtered.length === 0 && (
          <div className="text-center py-12">
            <Clock className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground font-display">No research sessions yet</p>
            <p className="text-xs text-muted-foreground mt-1">Start a research query from the Dashboard</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => navigate("/")}>
              <Play className="w-4 h-4 mr-2" /> Start Research
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
