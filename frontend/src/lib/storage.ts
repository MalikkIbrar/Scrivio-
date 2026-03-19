/**
 * Type-safe localStorage wrapper with error handling
 */

const STORAGE_PREFIX = "research_ai_";

export function getStorageKey(key: string): string {
  return `${STORAGE_PREFIX}${key}`;
}

export function setItem<T>(key: string, value: T): boolean {
  try {
    const serialized = JSON.stringify(value);
    localStorage.setItem(getStorageKey(key), serialized);
    return true;
  } catch (error) {
    console.error(`[Storage] Failed to set ${key}:`, error);
    return false;
  }
}

export function getItem<T>(key: string, defaultValue: T): T {
  try {
    const item = localStorage.getItem(getStorageKey(key));
    if (item === null) return defaultValue;
    return JSON.parse(item) as T;
  } catch (error) {
    console.error(`[Storage] Failed to get ${key}:`, error);
    return defaultValue;
  }
}

export function removeItem(key: string): boolean {
  try {
    localStorage.removeItem(getStorageKey(key));
    return true;
  } catch (error) {
    console.error(`[Storage] Failed to remove ${key}:`, error);
    return false;
  }
}

export function clearAll(): boolean {
  try {
    const keys = Object.keys(localStorage).filter(k => k.startsWith(STORAGE_PREFIX));
    keys.forEach(k => localStorage.removeItem(k));
    return true;
  } catch (error) {
    console.error("[Storage] Failed to clear:", error);
    return false;
  }
}

// Specific storage helpers
export const storage = {
  // Settings
  getBackendUrl: () => getItem<string>("backend_url", ""),
  setBackendUrl: (url: string) => setItem("backend_url", url),
  
  // API Keys (stored locally, pushed to backend separately)
  getApiKeys: () => getItem<Record<string, string>>("api_keys", {}),
  setApiKeys: (keys: Record<string, string>) => setItem("api_keys", keys),
  
  // Session
  getLastSessionId: () => getItem<string | null>("last_session_id", null),
  setLastSessionId: (id: string | null) => setItem("last_session_id", id),
  
  // UI Preferences
  getSidebarCollapsed: () => getItem<boolean>("sidebar_collapsed", false),
  setSidebarCollapsed: (collapsed: boolean) => setItem("sidebar_collapsed", collapsed),
  
  // Research history (last 10 queries)
  getRecentQueries: () => getItem<string[]>("recent_queries", []),
  addRecentQuery: (query: string) => {
    const recent = getItem<string[]>("recent_queries", []);
    const updated = [query, ...recent.filter(q => q !== query)].slice(0, 10);
    setItem("recent_queries", updated);
  },
};
