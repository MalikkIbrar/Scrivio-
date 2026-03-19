/**
 * Input validation utilities for production safety
 */

// Sanitize user input to prevent XSS
export function sanitizeInput(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Validate URL format
export function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return ["http:", "https:"].includes(parsed.protocol);
  } catch {
    return false;
  }
}

// Validate API key format (basic check)
export function isValidApiKey(key: string): boolean {
  // Most API keys are alphanumeric with optional dashes/underscores
  // Minimum length of 20 characters
  return /^[A-Za-z0-9_-]{20,}$/.test(key.trim());
}

// Validate email format
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Truncate text with ellipsis
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 3) + "...";
}

// Remove leading/trailing whitespace and collapse multiple spaces
export function normalizeWhitespace(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

// Validate research query
export function validateResearchQuery(query: string): {
  valid: boolean;
  error?: string;
} {
  const trimmed = query.trim();
  
  if (!trimmed) {
    return { valid: false, error: "Query cannot be empty" };
  }
  
  if (trimmed.length < 10) {
    return { valid: false, error: "Query must be at least 10 characters" };
  }
  
  if (trimmed.length > 1000) {
    return { valid: false, error: "Query must be less than 1000 characters" };
  }
  
  return { valid: true };
}

// Validate backend URL
export function validateBackendUrl(url: string): {
  valid: boolean;
  error?: string;
} {
  if (!url.trim()) {
    return { valid: false, error: "URL cannot be empty" };
  }
  
  if (!isValidUrl(url)) {
    return { valid: false, error: "Invalid URL format" };
  }
  
  return { valid: true };
}
