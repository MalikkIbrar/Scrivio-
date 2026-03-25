import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import { ArrowLeft, Download, Copy, Check, BookOpen, Quote, BarChart3, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useResearchStore } from "@/hooks/useResearchStore";
import { api, type PaperResult } from "@/api/client";
import { toast } from "@/components/ui/sonner";

export default function OutputPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { currentPaper: storePaper } = useResearchStore();

  const [paper, setPaper] = useState<PaperResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"paper" | "citations" | "graphs">("paper");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!sessionId) { setLoading(false); return; }

    // Use in-memory store if it matches
    if (storePaper?.paper_id === sessionId && storePaper.sections?.length) {
      setPaper(storePaper);
      setLoading(false);
      return;
    }

    // Fetch from API
    setLoading(true);
    api.getPaper(sessionId)
      .then(p => { setPaper(p); setLoading(false); })
      .catch(e => { setError(e.message || "Failed to load paper"); setLoading(false); });
  }, [sessionId]);

  const sections = paper?.sections ?? [];
  const citations = paper?.citations ?? [];
  const graphs = paper?.figures ?? [];
  const paperName = paper?.name ?? "Research Paper";
  const fullMarkdown = sections.map(s => `## ${s.title}\n\n${s.content}`).join("\n\n---\n\n");

  const handleCopy = () => {
    navigator.clipboard.writeText(fullMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExport = async (format: "docx" | "pdf" | "latex" | "markdown") => {
    if (!sessionId) return;
    try {
      await api.exportPaper(sessionId, format);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  };

  // ── Loading ──────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full min-h-[60vh]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Loading paper...</p>
        </div>
      </div>
    );
  }

  // ── Error ────────────────────────────────────────────────────────────────
  if (error || !paper) {
    return (
      <div className="max-w-2xl mx-auto p-6 text-center py-20">
        <p className="text-muted-foreground mb-2">{error || "Paper not found."}</p>
        <p className="text-xs text-muted-foreground mb-6">
          The paper may still be processing. Check History for its status.
        </p>
        <Button variant="outline" size="sm" onClick={() => navigate("/history")}>
          ← Back to History
        </Button>
      </div>
    );
  }

  // ── Paper not complete yet ───────────────────────────────────────────────
  if (paper.status !== "complete") {
    return (
      <div className="max-w-2xl mx-auto p-6 text-center py-20">
        <p className="text-muted-foreground mb-2">
          This paper is currently <strong>{paper.status}</strong>.
        </p>
        <p className="text-xs text-muted-foreground mb-6">Check back once it completes.</p>
        <Button variant="outline" size="sm" onClick={() => navigate("/history")}>
          ← Back to History
        </Button>
      </div>
    );
  }

  const tabs = [
    { id: "paper" as const,     label: "Paper",     icon: BookOpen, count: sections.length },
    { id: "citations" as const, label: "Citations", icon: Quote,    count: citations.length },
    { id: "graphs" as const,    label: "Graphs",    icon: BarChart3, count: graphs.length },
  ];

  return (
    <div className="max-w-4xl mx-auto p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6 gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="icon" onClick={() => navigate("/history")}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="font-display text-xl font-bold text-foreground">{paperName}</h1>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">
              {sections.length} sections · {citations.length} citations · {paper.word_count?.toLocaleString() ?? "?"} words
            </p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button variant="outline" size="sm" onClick={handleCopy}>
            {copied ? <Check className="w-4 h-4 mr-1" /> : <Copy className="w-4 h-4 mr-1" />}
            {copied ? "Copied" : "Copy MD"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport("docx")}>
            <Download className="w-4 h-4 mr-1" /> Word
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport("pdf")}>
            <Download className="w-4 h-4 mr-1" /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport("latex")}>
            <Download className="w-4 h-4 mr-1" /> LaTeX
          </Button>
          <Button variant="default" size="sm" onClick={() => handleExport("markdown")}>
            <Download className="w-4 h-4 mr-1" /> Markdown
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-secondary rounded-lg p-1">
        {tabs.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-display transition-colors flex-1 justify-center ${
              activeTab === tab.id
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
            <span className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded">{tab.count}</span>
          </button>
        ))}
      </div>

      {/* Paper tab */}
      {activeTab === "paper" && (
        <div className="space-y-6">
          {sections.map((section, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.06 }}
              className="bg-card border border-border rounded-lg p-6"
            >
              <h2 className="font-display font-bold text-lg text-foreground mb-4">{section.title}</h2>
              <div className="prose prose-sm prose-invert max-w-none text-sm text-foreground/80 leading-relaxed">
                <ReactMarkdown>{section.content}</ReactMarkdown>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Citations tab */}
      {activeTab === "citations" && (
        <div className="space-y-2">
          {citations.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">No citations</div>
          ) : citations.map((c, i) => {
            const cite = c as { title?: string; authors?: string[]; year?: string; doi?: string; url?: string };
            const doi = cite.doi?.startsWith("10.") ? cite.doi : "";
            const url = doi ? `https://doi.org/${doi}` : (cite.url ?? "");
            return (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.03 }}
                className="bg-card border border-border rounded-lg p-4 flex items-start gap-4"
              >
                <span className="text-xs font-mono text-primary bg-primary/10 px-2 py-1 rounded shrink-0">
                  [{i + 1}]
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-foreground font-medium">{cite.title ?? "Untitled"}</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {cite.authors?.slice(0, 3).join(", ")}{(cite.authors?.length ?? 0) > 3 ? " et al." : ""} · {cite.year ?? ""}
                  </p>
                  {url && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] font-mono text-primary hover:underline mt-1 block truncate"
                    >
                      {doi ? `DOI: ${doi}` : url}
                    </a>
                  )}
                </div>
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Graphs tab */}
      {activeTab === "graphs" && (
        <div className="space-y-4">
          {graphs.length === 0 ? (
            <div className="text-center py-12">
              <BarChart3 className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No graphs generated</p>
              <p className="text-xs text-muted-foreground mt-1">
                Graphs are generated when statistical data is found in sources
              </p>
            </div>
          ) : graphs.map((g, i) => (
            <div key={i} className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground mb-2">{g.caption}</p>
              <img src={`/data/uploads/${g.filename}`} alt={g.caption} className="w-full rounded" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
