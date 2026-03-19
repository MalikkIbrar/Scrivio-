import { useState, useEffect, useCallback, useRef } from "react";
import { Search, X, Command } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { storage } from "@/lib/storage";

const ROUTES = [
  { path: "/", label: "Dashboard", keywords: ["home", "main", "agents"] },
  { path: "/chat", label: "Brain Chat", keywords: ["chat", "message", "talk", "ai"] },
  { path: "/papers", label: "Papers", keywords: ["papers", "documents", "research", "pdfs"] },
  { path: "/history", label: "History", keywords: ["history", "past", "sessions", "previous"] },
  { path: "/settings", label: "Settings", keywords: ["settings", "config", "api", "keys"] },
  { path: "/docs", label: "Architecture", keywords: ["docs", "documentation", "architecture"] },
];

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const recentQueries = storage.getRecentQueries();

  const filtered = ROUTES.filter(route => {
    const search = query.toLowerCase();
    return (
      route.label.toLowerCase().includes(search) ||
      route.path.toLowerCase().includes(search) ||
      route.keywords.some(k => k.includes(search))
    );
  });

  const handleSelect = useCallback((path: string) => {
    navigate(path);
    setOpen(false);
    setQuery("");
  }, [navigate]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Open with Cmd/Ctrl + K
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setOpen(prev => !prev);
      }
      
      // Close with Escape
      if (e.key === "Escape" && open) {
        setOpen(false);
        setQuery("");
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus();
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, 0));
    } else if (e.key === "Enter" && filtered[selectedIndex]) {
      handleSelect(filtered[selectedIndex].path);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm"
          />
          
          {/* Palette */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: -20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -20 }}
            className="fixed top-[20%] left-1/2 -translate-x-1/2 z-50 w-full max-w-lg bg-card border border-border rounded-xl shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
          >
            {/* Search input */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-border">
              <Search className="w-5 h-5 text-muted-foreground shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Search pages..."
                className="flex-1 bg-transparent text-foreground placeholder:text-muted-foreground focus:outline-none font-display"
                aria-label="Search"
              />
              <button 
                onClick={() => setOpen(false)}
                className="p-1 text-muted-foreground hover:text-foreground"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Results */}
            <div className="max-h-80 overflow-y-auto py-2">
              {filtered.length === 0 ? (
                <p className="px-4 py-8 text-center text-muted-foreground text-sm">No results found</p>
              ) : (
                filtered.map((route, idx) => (
                  <button
                    key={route.path}
                    onClick={() => handleSelect(route.path)}
                    className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                      idx === selectedIndex 
                        ? "bg-accent text-accent-foreground" 
                        : "text-foreground hover:bg-muted"
                    }`}
                    role="option"
                    aria-selected={idx === selectedIndex}
                  >
                    <span className="font-display text-sm">{route.label}</span>
                    <span className="text-xs text-muted-foreground font-mono ml-auto">{route.path}</span>
                  </button>
                ))
              )}
            </div>

            {/* Recent queries */}
            {recentQueries.length > 0 && !query && (
              <div className="border-t border-border px-4 py-3">
                <p className="text-xs text-muted-foreground mb-2">Recent searches</p>
                <div className="flex flex-wrap gap-2">
                  {recentQueries.slice(0, 5).map((q, i) => (
                    <span key={i} className="text-xs bg-muted px-2 py-1 rounded font-mono text-muted-foreground">
                      {q.slice(0, 30)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="border-t border-border px-4 py-2 flex items-center gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono">↑↓</kbd> navigate
              </span>
              <span className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono">↵</kbd> select
              </span>
              <span className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono">esc</kbd> close
              </span>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

// Trigger button for mobile/touch users
export function CommandPaletteTrigger({ onClick }: { onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 px-3 py-1.5 bg-muted border border-border rounded-md text-sm text-muted-foreground hover:text-foreground transition-colors"
      aria-label="Open command palette"
    >
      <Command className="w-4 h-4" />
      <span className="hidden sm:inline">Search</span>
      <kbd className="hidden sm:inline text-xs bg-background px-1.5 py-0.5 rounded font-mono">⌘K</kbd>
    </button>
  );
}
