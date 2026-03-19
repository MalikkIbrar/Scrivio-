/**
 * Production-ready environment configuration
 */

interface AppConfig {
  apiUrl: string;
  wsUrl: string;
  environment: "development" | "staging" | "production";
  version: string;
  features: {
    enableAnalytics: boolean;
    enableDebugMode: boolean;
    enableMockData: boolean;
  };
}

function getEnvironment(): "development" | "staging" | "production" {
  const hostname = window.location.hostname;
  
  if (hostname === "localhost" || hostname === "127.0.0.1") {
    return "development";
  }
  
  if (hostname.includes("staging") || hostname.includes("preview")) {
    return "staging";
  }
  
  return "production";
}

function getConfig(): AppConfig {
  const env = getEnvironment();
  
  // Base config
  const config: AppConfig = {
    apiUrl: import.meta.env.VITE_API_URL || "",
    wsUrl: import.meta.env.VITE_WS_URL || "",
    environment: env,
    version: import.meta.env.VITE_APP_VERSION || "1.0.0",
    features: {
      enableAnalytics: env === "production",
      enableDebugMode: env === "development",
      enableMockData: !import.meta.env.VITE_API_URL,
    },
  };

  return config;
}

export const config = getConfig();

// Type-safe environment variable access
export function getEnvVar(key: string, defaultValue = ""): string {
  return import.meta.env[key] ?? defaultValue;
}

// Check if we're in production
export const isProduction = config.environment === "production";
export const isDevelopment = config.environment === "development";
