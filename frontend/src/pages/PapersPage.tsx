import { useState, useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { Search, FileText, ExternalLink, Trash2, Upload, Loader2, Plus, Edit2, Save, CheckSquare, Square, Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useResearchStore } from "@/hooks/useResearchStore";
import { researchApi } from "@/lib/researchApi";
import { toast } from "@/components/ui/sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

interface Paper {
  id: string;
  title: string;
  authors: string[];
  year: number;
  source: string;
  downloadUrl?: string;
  abstract?: string;
  addedAt: Date;
  status: "downloaded" | "indexed" | "pending" | "error";
  sessionId?: string;
  notes?: string;
}

const DEMO_PAPERS: Paper[] = [
  {
    id: "1",
    title: "Attention Is All You Need",
    authors: ["Vaswani, A.", "Shazeer, N.", "Parmar, N."],
    year: 2017,
    source: "arXiv:1706.03762",
    downloadUrl: "https://arxiv.org/abs/1706.03762",
    abstract: "The dominant sequence transduction models are based on complex recurrent or convolutional neural networks...",
    addedAt: new Date("2024-01-15"),
    status: "indexed",
    sessionId: "sess-001",
  },
  {
    id: "2",
    title: "BERT: Pre-training of Deep Bidirectional Transformers",
    authors: ["Devlin, J.", "Chang, M.", "Lee, K.", "Toutanova, K."],
    year: 2019,
    source: "arXiv:1810.04805",
    downloadUrl: "https://arxiv.org/abs/1810.04805",
    abstract: "We introduce a new language representation model called BERT...",
    addedAt: new Date("2024-01-16"),
    status: "indexed",
    sessionId: "sess-001",
  },
  {
    id: "3",
    title: "GPT-4 Technical Report",
    authors: ["OpenAI"],
    year: 2023,
    source: "arXiv:2303.08774",
    downloadUrl: "https://arxiv.org/abs/2303.08774",
    abstract: "We report the development of GPT-4, a large-scale, multimodal model...",
    addedAt: new Date("2024-01-10"),
    status: "indexed",
    notes: "Key reference for capabilities comparison",
  },
];

const STATUS_STYLES: Record<string, string> = {
  indexed: "bg-agent-complete/20 text-agent-complete border-agent-complete/40",
  downloaded: "bg-agent-running/20 text-agent-running border-agent-running/40",
  pending: "bg-agent-pending/20 text-agent-pending border-agent-pending/40",
  error: "bg-agent-error/20 text-agent-error border-agent-error/40",
};

const EMPTY_PAPER: Omit<Paper, "id" | "addedAt"> = {
  title: "",
  authors: [],
  year: new Date().getFullYear(),
  source: "",
  downloadUrl: "",
  abstract: "",
  status: "pending",
  notes: "",
};

export default function PapersPage() {
  const { connectionStatus, sessionId, isProcessing } = useResearchStore();
  const [papers, setPapers] = useState<Paper[]>(DEMO_PAPERS);
  const [isSyncing, setIsSyncing] = useState(false);
  const pollIntervalRef = useRef<number | null>(null);
  
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingPaper, setEditingPaper] = useState<Paper | null>(null);
  const [formData, setFormData] = useState(EMPTY_PAPER);
  const [authorsInput, setAuthorsInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (connectionStatus !== "connected" || !sessionId) {
      return;
    }

    const fetchPapers = async () => {
      try {
        setIsSyncing(true);
        const { papers: apiPapers } = await researchApi.getSessionPapers(sessionId);
        const mapped: Paper[] = apiPapers.map((p, i) => ({
          id: `api-${i}-${p.title.slice(0, 10)}`,
          title: p.title,
          authors: p.authors,
          year: p.year,
          source: p.source,
          downloadUrl: p.downloadUrl,
          addedAt: new Date(),
          status: p.downloadUrl ? "indexed" : "pending",
          sessionId: sessionId,
        }));
        setPapers(prev => {
          const userPapers = prev.filter(p => p.id.startsWith("user-") || !p.sessionId);
          return [...mapped, ...userPapers];
        });
      } catch {
        // Keep existing papers on error
      } finally {
        setIsSyncing(false);
      }
    };

    fetchPapers();

    if (isProcessing) {
      pollIntervalRef.current = window.setInterval(fetchPapers, 3000);
    }

    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [connectionStatus, sessionId, isProcessing]);

  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<string>("all");

  const filtered = papers.filter(p => {
    const matchesSearch = !search || p.title.toLowerCase().includes(search.toLowerCase()) || p.authors.some(a => a.toLowerCase().includes(search.toLowerCase()));
    const matchesFilter = filterStatus === "all" || p.status === filterStatus;
    return matchesSearch && matchesFilter;
  });

  const removePaper = (id: string) => {
    setPapers(prev => prev.filter(p => p.id !== id));
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const selectAll = () => {
    if (selectedIds.size === filtered.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map(p => p.id)));
    }
  };

  const bulkRemove = () => {
    setPapers(prev => prev.filter(p => !selectedIds.has(p.id)));
    setSelectedIds(new Set());
    setSelectionMode(false);
  };

  const openPaperInNewTab = (url: string) => {
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const copyUrl = (url: string, id: string) => {
    navigator.clipboard.writeText(url);
    setCopiedId(id);
    toast.success("URL copied to clipboard");
    setTimeout(() => setCopiedId(null), 2000);
  };

  const openEditDialog = (paper?: Paper) => {
    if (paper) {
      setEditingPaper(paper);
      setFormData({
        title: paper.title,
        authors: paper.authors,
        year: paper.year,
        source: paper.source,
        downloadUrl: paper.downloadUrl || "",
        abstract: paper.abstract || "",
        status: paper.status,
        notes: paper.notes || "",
      });
      setAuthorsInput(paper.authors.join(", "));
    } else {
      setEditingPaper(null);
      setFormData(EMPTY_PAPER);
      setAuthorsInput("");
    }
    setEditDialogOpen(true);
  };

  const handleSavePaper = () => {
    const authorsArray = authorsInput.split(",").map(a => a.trim()).filter(Boolean);
    
    if (!formData.title.trim()) return;

    if (editingPaper) {
      setPapers(prev => prev.map(p => 
        p.id === editingPaper.id 
          ? { ...p, ...formData, authors: authorsArray }
          : p
      ));
    } else {
      const newPaper: Paper = {
        id: `user-${Date.now()}`,
        ...formData,
        authors: authorsArray,
        addedAt: new Date(),
      };
      setPapers(prev => [newPaper, ...prev]);
    }
    
    setEditDialogOpen(false);
    setEditingPaper(null);
    setFormData(EMPTY_PAPER);
    setAuthorsInput("");
  };

  return (
    <div className="max-w-5xl mx-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold text-foreground flex items-center gap-2">
            My Library
            {isSyncing && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {papers.length} papers · {papers.filter(p => p.status === "indexed").length} indexed
          </p>
        </div>
        <div className="flex gap-2">
          <Button 
            variant={selectionMode ? "secondary" : "outline"} 
            size="sm" 
            onClick={() => {
              setSelectionMode(!selectionMode);
              setSelectedIds(new Set());
            }}
          >
            <CheckSquare className="w-4 h-4 mr-2" />
            {selectionMode ? "Cancel" : "Select"}
          </Button>
          <Button variant="outline" size="sm" onClick={() => openEditDialog()}>
            <Plus className="w-4 h-4 mr-2" /> Add Paper
          </Button>
          <Button variant="default" size="sm">
            <Upload className="w-4 h-4 mr-2" /> Upload PDF
          </Button>
        </div>
      </div>

      {/* Bulk Actions */}
      {selectionMode && selectedIds.size > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-secondary border border-border rounded-lg p-3 mb-4 flex items-center justify-between"
        >
          <div className="flex items-center gap-3">
            <button onClick={selectAll} className="text-xs text-muted-foreground hover:text-foreground">
              {selectedIds.size === filtered.length ? "Deselect all" : "Select all"}
            </button>
            <span className="text-sm font-medium text-foreground">
              {selectedIds.size} selected
            </span>
          </div>
          <Button variant="destructive" size="sm" onClick={bulkRemove}>
            <Trash2 className="w-3.5 h-3.5 mr-1" /> Remove
          </Button>
        </motion.div>
      )}

      {/* Search & Filter */}
      <div className="flex gap-3 mb-6">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search papers by title or author..."
            className="w-full bg-secondary border border-border rounded-lg pl-10 pr-4 py-2.5 text-sm font-display text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <div className="flex gap-1">
          {["all", "indexed", "downloaded", "pending"].map(status => (
            <button
              key={status}
              onClick={() => setFilterStatus(status)}
              className={`px-3 py-2 rounded-md text-xs font-mono capitalize transition-colors ${
                filterStatus === status
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground hover:text-foreground"
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Papers List */}
      <div className="space-y-3">
        {filtered.map((paper, i) => (
          <motion.div
            key={paper.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.03 }}
            className={`bg-card border rounded-lg p-5 transition-all group border-border hover:border-primary/30 ${
              selectedIds.has(paper.id) ? "ring-2 ring-primary" : ""
            }`}
          >
            <div className="flex items-start gap-4">
              {selectionMode && (
                <button onClick={() => toggleSelect(paper.id)} className="mt-1 shrink-0">
                  {selectedIds.has(paper.id) ? (
                    <CheckSquare className="w-5 h-5 text-primary" />
                  ) : (
                    <Square className="w-5 h-5 text-muted-foreground" />
                  )}
                </button>
              )}
              
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <FileText className="w-4 h-4 text-primary shrink-0" />
                  <h3 
                    className={`font-display font-semibold text-sm text-foreground truncate ${paper.downloadUrl ? "cursor-pointer hover:text-primary transition-colors" : ""}`}
                    onClick={() => paper.downloadUrl && openPaperInNewTab(paper.downloadUrl)}
                    title={paper.downloadUrl ? "Click to open in new tab" : undefined}
                  >
                    {paper.title}
                  </h3>
                </div>
                <p className="text-xs text-muted-foreground font-mono mb-2">
                  {paper.authors.join(", ")} · {paper.year}
                </p>
                {paper.abstract && (
                  <p className="text-xs text-foreground/60 line-clamp-2 mb-2">{paper.abstract}</p>
                )}
                {paper.notes && (
                  <p className="text-xs text-primary/80 italic mb-2">📝 {paper.notes}</p>
                )}
                <div className="flex items-center gap-3">
                  <span className="text-[10px] font-mono text-muted-foreground">{paper.source}</span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    Added {paper.addedAt.toLocaleDateString()}
                  </span>
                  {paper.sessionId && (
                    <span className="text-[10px] font-mono text-primary/60">
                      From session {paper.sessionId}
                    </span>
                  )}
                </div>
              </div>
              
              <div className="flex items-center gap-2 shrink-0">
                <span className={`text-[10px] font-mono uppercase px-2 py-1 rounded-full border ${STATUS_STYLES[paper.status]}`}>
                  {paper.status}
                </span>
                <Button 
                  variant="outline" 
                  size="icon" 
                  className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity"
                  onClick={() => openEditDialog(paper)}
                  title="Edit paper"
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </Button>
                {paper.downloadUrl && (
                  <>
                    <Button 
                      variant="outline" 
                      size="icon" 
                      className="h-8 w-8 opacity-0 group-hover:opacity-100 transition-opacity"
                      onClick={() => copyUrl(paper.downloadUrl!, paper.id)}
                      title="Copy URL"
                    >
                      {copiedId === paper.id ? (
                        <Check className="w-3.5 h-3.5 text-primary" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </Button>
                    <Button 
                      variant="outline" 
                      size="icon" 
                      className="h-8 w-8"
                      onClick={() => openPaperInNewTab(paper.downloadUrl!)}
                      title="Open in new tab"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Button>
                  </>
                )}
                <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => removePaper(paper.id)} title="Remove paper">
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </motion.div>
        ))}

        {filtered.length === 0 && (
          <div className="text-center py-12">
            <FileText className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground font-display">No papers found</p>
            <p className="text-xs text-muted-foreground mt-1">
              Papers from research sessions will appear here, or add them manually
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => openEditDialog()}>
              <Plus className="w-4 h-4 mr-2" /> Add your first paper
            </Button>
          </div>
        )}
      </div>

      {/* Edit/Create Paper Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display">
              {editingPaper ? "Edit Paper" : "Add New Paper"}
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Title *</label>
              <input
                value={formData.title}
                onChange={e => setFormData(prev => ({ ...prev, title: e.target.value }))}
                placeholder="Paper title"
                className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Authors</label>
              <input
                value={authorsInput}
                onChange={e => setAuthorsInput(e.target.value)}
                placeholder="Author names, separated by commas"
                className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Year</label>
                <input
                  type="number"
                  value={formData.year}
                  onChange={e => setFormData(prev => ({ ...prev, year: parseInt(e.target.value) || new Date().getFullYear() }))}
                  className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
              <div>
                <label className="text-sm font-medium text-foreground mb-1.5 block">Source</label>
                <input
                  value={formData.source}
                  onChange={e => setFormData(prev => ({ ...prev, source: e.target.value }))}
                  placeholder="arXiv, DOI, etc."
                  className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>
            </div>
            
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">PDF URL</label>
              <input
                value={formData.downloadUrl}
                onChange={e => setFormData(prev => ({ ...prev, downloadUrl: e.target.value }))}
                placeholder="https://..."
                className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-sm font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>
            
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Abstract</label>
              <textarea
                value={formData.abstract}
                onChange={e => setFormData(prev => ({ ...prev, abstract: e.target.value }))}
                placeholder="Paper abstract (optional)"
                rows={2}
                className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
              />
            </div>
            
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Notes</label>
              <textarea
                value={formData.notes}
                onChange={e => setFormData(prev => ({ ...prev, notes: e.target.value }))}
                placeholder="Your notes about this paper..."
                rows={2}
                className="w-full bg-secondary border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring resize-none"
              />
            </div>
            
            <div>
              <label className="text-sm font-medium text-foreground mb-1.5 block">Status</label>
              <div className="flex gap-2 flex-wrap">
                {(["pending", "downloaded", "indexed", "error"] as const).map(status => (
                  <button
                    key={status}
                    onClick={() => setFormData(prev => ({ ...prev, status }))}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono capitalize transition-colors border ${
                      formData.status === status
                        ? STATUS_STYLES[status]
                        : "bg-secondary text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>
          </div>
          
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSavePaper} disabled={!formData.title.trim()}>
              <Save className="w-4 h-4 mr-2" />
              {editingPaper ? "Save Changes" : "Add Paper"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
