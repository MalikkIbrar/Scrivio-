import { useState, useEffect } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Brain, MessageSquare, Settings, LayoutDashboard, FileText, 
  ChevronLeft, ChevronRight, BookOpen, Clock, Menu, X, Activity 
} from "lucide-react";
import { storage } from "@/lib/storage";
import { useIsMobile } from "@/hooks/use-mobile";

const NAV_ITEMS = [
  { path: "/", icon: LayoutDashboard, label: "Dashboard", shortcut: "D" },
  { path: "/chat", icon: MessageSquare, label: "Brain Chat", shortcut: "C" },
  { path: "/papers", icon: BookOpen, label: "My Library", shortcut: "P" },
  { path: "/history", icon: Clock, label: "History", shortcut: "H" },
  { path: "/panel", icon: Activity, label: "Panel", shortcut: "O" },
  { path: "/settings", icon: Settings, label: "Settings", shortcut: "S" },
  { path: "/docs", icon: FileText, label: "Architecture", shortcut: "A" },
];

export default function AppSidebar() {
  const isMobile = useIsMobile();
  const [collapsed, setCollapsed] = useState(() => storage.getSidebarCollapsed());
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  // Persist collapsed state
  useEffect(() => {
    storage.setSidebarCollapsed(collapsed);
  }, [collapsed]);

  // Close mobile menu on navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Close mobile menu on escape
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, []);

  const SidebarContent = ({ mobile = false }: { mobile?: boolean }) => (
    <>
      {/* Logo */}
      <div className="flex items-center gap-3 px-4 h-16 border-b border-sidebar-border">
        <div className="w-8 h-8 rounded-lg bg-primary flex items-center justify-center shrink-0">
          <Brain className="w-5 h-5 text-primary-foreground" />
        </div>
        {(!collapsed || mobile) && (
          <motion.span 
            initial={{ opacity: 0 }} 
            animate={{ opacity: 1 }} 
            className="font-display font-bold text-foreground text-lg"
          >
            ResearchAI
          </motion.span>
        )}
        {mobile && (
          <button
            onClick={() => setMobileOpen(false)}
            className="ml-auto p-2 text-muted-foreground hover:text-foreground"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Nav */}
      <nav className="flex-1 py-4 px-2 space-y-1" role="navigation" aria-label="Main navigation">
        {NAV_ITEMS.map(({ path, icon: Icon, label, shortcut }) => {
          const isActive = location.pathname === path;
          return (
            <NavLink
              key={path}
              to={path}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-md transition-colors focus:outline-none focus:ring-2 focus:ring-ring ${
                isActive
                  ? "bg-sidebar-accent text-sidebar-primary"
                  : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              }`}
              aria-current={isActive ? "page" : undefined}
            >
              <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
              {(!collapsed || mobile) && (
                <span className="font-display text-sm font-medium flex-1">{label}</span>
              )}
              {(!collapsed || mobile) && (
                <kbd className="hidden sm:inline-block text-[10px] font-mono text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                  g+{shortcut.toLowerCase()}
                </kbd>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Collapse (desktop only) */}
      {!mobile && (
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex items-center justify-center h-12 border-t border-sidebar-border text-sidebar-foreground hover:text-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-ring"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      )}
    </>
  );

  // Mobile: Hamburger + Drawer
  if (isMobile) {
    return (
      <>
        {/* Mobile header */}
        <header className="fixed top-0 left-0 right-0 z-40 h-14 bg-sidebar border-b border-sidebar-border flex items-center px-4">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 text-foreground hover:bg-sidebar-accent rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
            aria-label="Open menu"
            aria-expanded={mobileOpen}
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2 ml-3">
            <div className="w-6 h-6 rounded-md bg-primary flex items-center justify-center">
              <Brain className="w-4 h-4 text-primary-foreground" />
            </div>
            <span className="font-display font-bold text-foreground">ResearchAI</span>
          </div>
        </header>

        {/* Mobile drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMobileOpen(false)}
                className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm"
                aria-hidden="true"
              />
              {/* Drawer */}
              <motion.aside
                initial={{ x: -280 }}
                animate={{ x: 0 }}
                exit={{ x: -280 }}
                transition={{ type: "spring", damping: 25, stiffness: 300 }}
                className="fixed top-0 left-0 bottom-0 z-50 w-[280px] bg-sidebar border-r border-sidebar-border flex flex-col"
                role="dialog"
                aria-modal="true"
                aria-label="Navigation menu"
              >
                <SidebarContent mobile />
              </motion.aside>
            </>
          )}
        </AnimatePresence>

        {/* Spacer for fixed header */}
        <div className="h-14 shrink-0" />
      </>
    );
  }

  // Desktop: Collapsible sidebar
  return (
    <motion.aside
      animate={{ width: collapsed ? 64 : 240 }}
      transition={{ duration: 0.2 }}
      className="h-screen bg-sidebar border-r border-sidebar-border flex flex-col sticky top-0"
      role="complementary"
      aria-label="Sidebar"
    >
      <SidebarContent />
    </motion.aside>
  );
}
