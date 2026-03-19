import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

/**
 * Announces route changes to screen readers
 */
export function useAnnounceRoute() {
  const location = useLocation();
  const announcerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // Create announcer element if it doesn't exist
    if (!announcerRef.current) {
      const announcer = document.createElement("div");
      announcer.setAttribute("role", "status");
      announcer.setAttribute("aria-live", "polite");
      announcer.setAttribute("aria-atomic", "true");
      announcer.className = "sr-only";
      document.body.appendChild(announcer);
      announcerRef.current = announcer;
    }

    // Get page title from route
    const pageTitles: Record<string, string> = {
      "/": "Dashboard",
      "/chat": "Brain Chat",
      "/papers": "Papers",
      "/history": "History",
      "/settings": "Settings",
      "/docs": "Architecture Documentation",
    };

    const title = pageTitles[location.pathname] || "Page";
    
    // Announce after a short delay to ensure the page has rendered
    const timer = setTimeout(() => {
      if (announcerRef.current) {
        announcerRef.current.textContent = `Navigated to ${title}`;
      }
    }, 100);

    return () => clearTimeout(timer);
  }, [location.pathname]);
}

/**
 * Focus main content on route change
 */
export function useFocusOnRouteChange() {
  const location = useLocation();
  const isFirstRender = useRef(true);

  useEffect(() => {
    // Skip first render
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    // Focus main content area
    const main = document.getElementById("main-content");
    if (main) {
      main.focus({ preventScroll: true });
    }
  }, [location.pathname]);
}
