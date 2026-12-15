import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import AppSidebar from "@/components/AppSidebar";
import { SkipLink } from "@/components/SkipLink";
import OfflineIndicator from "@/components/OfflineIndicator";
import { useIsMobile } from "@/hooks/use-mobile";

// Lazy load pages for code splitting
const Dashboard = lazy(() => import("@/pages/Dashboard"));
const Chat = lazy(() => import("@/pages/Chat"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const DocsPage = lazy(() => import("@/pages/DocsPage"));
const PapersPage = lazy(() => import("@/pages/PapersPage"));
const HistoryPage = lazy(() => import("@/pages/HistoryPage"));
const OutputPage = lazy(() => import("@/pages/OutputPage"));
const PanelPage = lazy(() => import("@/pages/PanelPage"));
const NotFound = lazy(() => import("@/pages/NotFound"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      retry: 2,
      refetchOnWindowFocus: false,
    },
  },
});

function PageLoader() {
  return (
    <div className="flex items-center justify-center h-full min-h-[50vh]">
      <div className="flex flex-col items-center gap-4">
        <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-muted-foreground font-mono">Loading...</p>
      </div>
    </div>
  );
}

function AppLayout() {
  const isMobile = useIsMobile();

  return (
    <div className={`flex min-h-screen ${isMobile ? "flex-col" : ""}`}>
      <AppSidebar />
      <main 
        id="main-content" 
        className="flex-1 overflow-hidden focus:outline-none"
        tabIndex={-1}
        role="main"
        aria-label="Main content"
      >
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/papers" element={<PapersPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/output/:sessionId?" element={<OutputPage />} />
            <Route path="/panel" element={<PanelPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/docs" element={<DocsPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <SkipLink targetId="main-content" />
      <OfflineIndicator />
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <AppLayout />
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
