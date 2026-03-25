import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import ReactMarkdown from "react-markdown";
import { ArrowLeft, Download, Copy, Check, BookOpen, Quote, BarChart3, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useResearchStore } from "@/hooks/useResearchStore";
import { api } from "@/api/client";
import { toast } from "@/components/ui/sonner";

interface Section {
  title: string;
  content: string;
}

interface Citation {
  id: string;
  text: string;
  source: string;
  page?: number;
}

// Demo data when no live result is available
const DEMO_SECTIONS: Section[] = [
  {
    title: "1. Introduction",
    content: `The advent of transformer-based architectures has fundamentally reshaped the landscape of natural language processing (NLP). Since the publication of "Attention Is All You Need" [1], transformer models have demonstrated state-of-the-art performance across virtually every NLP benchmark, displacing previous approaches based on recurrent and convolutional architectures.

This review examines the evolution of transformer architectures from 2020 to the present, analyzing their impact on key NLP benchmarks including GLUE, SuperGLUE, SQuAD, and emerging multilingual evaluation frameworks.`,
  },
  {
    title: "2. Background and Related Work",
    content: `The transformer architecture introduced by Vaswani et al. [1] relies entirely on self-attention mechanisms, eschewing recurrence and convolution. This design choice enables significantly more parallelization during training and has proven remarkably scalable.

Key developments include:
- **BERT** [2]: Bidirectional pre-training via masked language modeling
- **GPT series** [3]: Autoregressive pre-training at increasing scale
- **T5** [4]: Text-to-text framework unifying NLP tasks
- **Vision Transformers (ViT)**: Extension to computer vision domains`,
  },
  {
    title: "3. Methodology",
    content: `We conducted a systematic review of 47 papers published between 2020 and 2024, sourced from Semantic Scholar, arXiv, and ACL Anthology. Papers were selected based on the following criteria:

1. **Relevance**: Direct evaluation on established NLP benchmarks
2. **Architecture**: Transformer-based or transformer-derived models
3. **Reproducibility**: Published code and/or detailed experimental methodology
4. **Impact**: Minimum 50 citations or acceptance at tier-1 venues

All selected papers were processed through our RAG pipeline, with chunks indexed in Qdrant for retrieval-augmented verification of claims.`,
  },
  {
    title: "4. Results and Analysis",
    content: `### 4.1 GLUE and SuperGLUE Performance

Performance on GLUE has reached near-human levels, with current state-of-the-art models achieving **91.3** on the SuperGLUE benchmark, surpassing human baseline of **89.8**.

### 4.2 Scaling Laws

Our analysis confirms the scaling law observations of Kaplan et al., showing log-linear improvements in benchmark performance with model size, dataset size, and compute budget.

### 4.3 Efficiency-Performance Tradeoff

Recent architectures like **Mistral**, **Llama 2**, and **Phi-2** demonstrate that architectural innovations can achieve competitive performance at significantly reduced parameter counts, challenging the "bigger is better" paradigm.`,
  },
  {
    title: "5. Conclusion",
    content: `Transformer architectures continue to dominate NLP benchmarks, with recent trends shifting focus from pure scale to efficiency, instruction-following capability, and multi-modal integration. The field is rapidly evolving toward more practical and deployable models that maintain strong benchmark performance while reducing computational requirements.

Future work should address the growing gap between benchmark performance and real-world task performance, particularly in domain-specific applications.`,
  },
];

const DEMO_CITATIONS: Citation[] = [
  { id: "1", text: "Vaswani, A., et al. (2017). Attention Is All You Need. NeurIPS.", source: "arXiv:1706.03762", page: 1 },
  { id: "2", text: "Devlin, J., et al. (2019). BERT: Pre-training of Deep Bidirectional Transformers. NAACL.", source: "arXiv:1810.04805", page: 4 },
  { id: "3", text: "Brown, T., et al. (2020). Language Models are Few-Shot Learners. NeurIPS.", source: "arXiv:2005.14165", page: 3 },
  { id: "4", text: "Raffel, C., et al. (2020). Exploring the Limits of Transfer Learning with T5. JMLR.", source: "arXiv:1910.10683", page: 12 },
  { id: "5", text: "Kaplan, J., et al. (2020). Scaling Laws for Neural Language Models.", source: "arXiv:2001.08361", page: 7 },
];

export default function OutputPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const { lastResult, currentPaper: storePaper } = useResearchStore();
  const [activeTab, setActiveTab] = useState<"paper" | "citations" | "graphs">("paper");
  const [copied, setCopied] = useState(false);
  const [fetchedPaper, setFetchedPaper] = useState<import("@/api/client").PaperResult | null>(null);
  const [loadError, setLoadError] = useState("");

  // Load paper from API if we have a paper_id in the URL and no in-memory result
  useEffect(() => {
    if (!sessionId) return;
    // If store already has this paper, use it
    if (storePaper?.paper_id === sessionId) return;
    api.getPaper(sessionId)
      .then(p => setFetchedPaper(p))
      .catch(() => setLoadError("Could not load paper. It may still be processing."));
  }, [sessionId, storePaper]);

  const currentPaper = storePaper?.paper_id === sessionId ? storePaper : fetchedPaper;

  // Map live API result to display format
  const liveSections: Section[] | null = currentPaper?.sections
    ? currentPaper.sections.map(s => ({ title: s.title, content: s.content }))
    : lastResult?.sections ?? null;

  const liveCitations: Citation[] | null = currentPaper?.citations
    ? currentPaper.citations.map((c, i) => ({
        id: String(i + 1),
        text: `${(c as Record<string, unknown>).authors ? (c as { authors: string[] }).authors.slice(0, 2).join(", ") : ""} (${(c as { year?: string }).year ?? ""}). ${(c as { title?: string }).title ?? ""}.`,
        source: (c as { doi?: string; url?: string }).doi || (c as { url?: string }).url || "",
      }))
    : lastResult?.citations?.map((c, i) => ({ id: String(i + 1), text: c.text, source: c.source, page: c.page })) ?? null;

  // Use live result if available, else demo
  const isLive = !!(currentPaper?.sections?.length);
  const sections = isLive ? currentPaper!.sections!.map(s => ({ title: s.title, content: s.content })) : (lastResult?.sections ?? DEMO_SECTIONS);
  const citations: Citation[] = isLive
    ? (currentPaper!.citations ?? []).map((c, i) => ({
        id: String(i + 1),
        text: `${(c as { authors?: string[] }).authors?.slice(0, 2).join(", ") ?? ""} (${(c as { year?: string }).year ?? ""}). ${(c as { title?: string }).title ?? ""}.`,
        source: (c as { doi?: string }).doi || (c as { url?: string }).url || "",
      }))
    : (lastResult?.citations?.map((c, i) => ({ id: String(i + 1), text: c.text, source: c.source, page: c.page })) ?? DEMO_CITATIONS);
  const graphs = currentPaper?.figures?.map(f => f.filename) ?? lastResult?.graphs ?? [];
  const paperName = currentPaper?.name ?? (sessionId ? `Paper ${sessionId.slice(0, 8)}` : "Latest result");

  const fullMarkdown = sections.map(s => `## ${s.title}\n\n${s.content}`).join("\n\n---\n\n");

  if (loadError && !currentPaper) {
    return (
      <div className="max-w-4xl mx-auto p-6 text-center py-20">
        <p className="text-muted-foreground">{loadError}</p>
        <Button variant="outline" size="sm" className="mt-4" onClick={() => navigate("/history")}>← Back to History</Button>
      </div>
    );
  }

  const handleCopy = () => {
    navigator.clipboard.writeText(fullMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([fullMarkdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `research-${sessionId || "output"}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExport = async (format: "docx" | "pdf" | "latex" | "markdown") => {
    if (!sessionId) {
      handleDownload();
      return;
    }
    try {
      await api.exportPaper(sessionId, format);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    }
  };

  const tabs = [
    { id: "paper" as const, label: "Paper", icon: BookOpen, count: sections.length },
    { id: "citations" as const, label: "Citations", icon: Quote, count: citations.length },
    { id: "graphs" as const, label: "Graphs", icon: BarChart3, count: graphs.length },
  ];

  return (
    <div className="max-w-4xl mx-auto p-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <h1 className="font-display text-2xl font-bold text-foreground">Research Output</h1>
            <p className="text-xs text-muted-foreground font-mono mt-0.5">
              {paperName} · {sections.length} sections · {citations.length} citations
            </p>
          </div>
        </div>
        <div className="flex gap-2">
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
          <Button variant="default" size="sm" onClick={() => handleExport("markdown")}>
            <Download className="w-4 h-4 mr-1" /> Download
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

      {/* Content */}
      {activeTab === "paper" && (
        <div className="space-y-6">
          {sections.map((section, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08 }}
              className="bg-card border border-border rounded-lg p-6"
            >
              <h2 className="font-display font-bold text-lg text-foreground mb-4">{section.title}</h2>
              <div className="prose prose-sm prose-invert max-w-none text-sm text-foreground/80">
                <ReactMarkdown>{section.content}</ReactMarkdown>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {activeTab === "citations" && (
        <div className="space-y-2">
          {citations.map((cite, i) => (
            <motion.div
              key={cite.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              className="bg-card border border-border rounded-lg p-4 flex items-start gap-4"
            >
              <span className="text-xs font-mono text-primary bg-primary/10 px-2 py-1 rounded shrink-0">
                [{cite.id}]
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-foreground">{cite.text}</p>
                <div className="flex items-center gap-3 mt-2 text-[10px] font-mono text-muted-foreground">
                  <span>{cite.source}</span>
                  {cite.page && <span>p. {cite.page}</span>}
                </div>
              </div>
            </motion.div>
          ))}
          {citations.length === 0 && (
            <div className="text-center py-12">
              <Quote className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No citations generated yet</p>
            </div>
          )}
        </div>
      )}

      {activeTab === "graphs" && (
        <div className="space-y-4">
          {graphs.length > 0 ? (
            graphs.map((graph, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: i * 0.1 }}
                className="bg-card border border-border rounded-lg p-4"
              >
                <img src={graph} alt={`Graph ${i + 1}`} className="w-full rounded" />
              </motion.div>
            ))
          ) : (
            <div className="text-center py-12">
              <BarChart3 className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">No graphs generated</p>
              <p className="text-xs text-muted-foreground mt-1">
                The Data Scientist agent generates visualizations when statistical data is found
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
