import { test, expect, Page } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCREENSHOTS_DIR = path.join(__dirname, "screenshots");

async function shot(page: Page, name: string) {
  fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
  await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${name}.png`), fullPage: true });
}

// ─── DASHBOARD ───────────────────────────────────────────────────────────────

test.describe("Dashboard", () => {
  test("loads and shows Agent Pipeline", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await shot(page, "01-dashboard");

    await expect(page.getByText("Agent Pipeline")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Brain Chat" })).toBeVisible();
  });

  test("sidebar is visible with all nav links", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await shot(page, "02-dashboard-sidebar");

    // Sidebar nav items
    await expect(page.getByRole("link", { name: /dashboard/i }).or(page.locator("nav a").first())).toBeVisible();
  });

  test("Connect button is present", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const connectBtn = page.getByRole("button", { name: /connect/i });
    await expect(connectBtn).toBeVisible();
    await shot(page, "03-dashboard-connect-btn");
  });

  test("agent cards render in pipeline", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    // Workers section heading
    await expect(page.getByText("Workers")).toBeVisible();
    await shot(page, "04-dashboard-agents");
  });

  test("chat panel has input box", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    // ChatPanel uses an <input>, not <textarea>
    const input = page.locator("input[placeholder*='Brain']");
    await expect(input).toBeVisible();
    await shot(page, "05-dashboard-chat-input");
  });

  test("typing in chat input works", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const input = page.locator("input[placeholder*='Brain']");
    await input.fill("Test research query about transformers");
    await expect(input).toHaveValue("Test research query about transformers");
    await shot(page, "06-dashboard-chat-typed");
  });
});

// ─── CHAT PAGE ────────────────────────────────────────────────────────────────

test.describe("Chat Page", () => {
  test("loads chat page", async ({ page }) => {
    await page.goto("/chat");
    await page.waitForLoadState("networkidle");
    await shot(page, "07-chat-page");

    const input = page.locator("input[placeholder*='Brain']");
    await expect(input).toBeVisible();
  });

  test("can type and submit a message", async ({ page }) => {
    await page.goto("/chat");
    await page.waitForLoadState("networkidle");

    const input = page.locator("input[placeholder*='Brain']");
    await input.fill("Hello, research assistant");
    await shot(page, "08-chat-typed");

    await input.press("Enter");
    await page.waitForTimeout(500);
    await shot(page, "09-chat-submitted");
  });
});

// ─── PAPERS PAGE ─────────────────────────────────────────────────────────────

test.describe("Papers Page", () => {
  test("loads with demo papers", async ({ page }) => {
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");
    await shot(page, "10-papers-page");

    await expect(page.getByText("My Papers")).toBeVisible();
    await expect(page.getByText("Attention Is All You Need")).toBeVisible();
    await expect(page.getByText("BERT: Pre-training of Deep Bidirectional Transformers")).toBeVisible();
    await expect(page.getByText("GPT-4 Technical Report")).toBeVisible();
  });

  test("search filters papers", async ({ page }) => {
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");

    const searchInput = page.locator("input[placeholder*='Search']");
    await searchInput.fill("BERT");
    await page.waitForTimeout(300);
    await shot(page, "11-papers-search");

    await expect(page.getByText("BERT: Pre-training of Deep Bidirectional Transformers")).toBeVisible();
    // Attention should be filtered out
    await expect(page.getByText("Attention Is All You Need")).not.toBeVisible();
  });

  test("status filter buttons work", async ({ page }) => {
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /indexed/i }).click();
    await page.waitForTimeout(300);
    await shot(page, "12-papers-filter-indexed");
  });

  test("Add Paper button opens dialog", async ({ page }) => {
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /Add Paper/i }).click();
    await page.waitForTimeout(300);
    await shot(page, "13-papers-add-dialog");

    await expect(page.getByText("Add New Paper")).toBeVisible();
    await expect(page.getByPlaceholder("Paper title")).toBeVisible();
  });

  test("can fill and save a new paper", async ({ page }) => {
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /Add Paper/i }).click();
    await page.waitForTimeout(200);

    await page.getByPlaceholder("Paper title").fill("My Test Paper on AI");
    await page.getByPlaceholder("Author names, separated by commas").fill("Smith, J., Doe, A.");
    await page.getByPlaceholder("arXiv, DOI, etc.").fill("arXiv:9999.99999");
    await shot(page, "14-papers-add-filled");

    await page.getByRole("button", { name: /Add Paper/i }).last().click();
    await page.waitForTimeout(300);
    await shot(page, "15-papers-after-add");

    await expect(page.getByText("My Test Paper on AI")).toBeVisible();
  });

  test("delete paper works", async ({ page }) => {
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");

    // Hover over first paper to reveal delete button
    const firstPaper = page.locator(".group").first();
    await firstPaper.hover();
    await page.waitForTimeout(200);

    const deleteBtn = firstPaper.locator("button[title='Remove paper']");
    await deleteBtn.click();
    await page.waitForTimeout(300);
    await shot(page, "16-papers-after-delete");
  });

  test("select mode works", async ({ page }) => {
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /Select/i }).click();
    await page.waitForTimeout(200);
    await shot(page, "17-papers-select-mode");

    // Cancel selection mode
    await page.getByRole("button", { name: /Cancel/i }).click();
    await shot(page, "18-papers-select-cancelled");
  });
});

// ─── HISTORY PAGE ─────────────────────────────────────────────────────────────

test.describe("History Page", () => {
  test("loads with demo sessions", async ({ page }) => {
    await page.goto("/history");
    await page.waitForLoadState("networkidle");
    await shot(page, "19-history-page");

    await expect(page.getByText("Research History")).toBeVisible();
    await expect(page.getByText(/Impact of transformer architectures/)).toBeVisible();
    await expect(page.getByText(/RAG vs fine-tuning/)).toBeVisible();
    await expect(page.getByText(/Multi-agent systems/)).toBeVisible();
  });

  test("search filters sessions", async ({ page }) => {
    await page.goto("/history");
    await page.waitForLoadState("networkidle");

    const searchInput = page.locator("input[placeholder*='Search']");
    await searchInput.fill("RAG");
    await page.waitForTimeout(300);
    await shot(page, "20-history-search");

    await expect(page.getByText(/RAG vs fine-tuning/)).toBeVisible();
    await expect(page.getByText(/Impact of transformer/)).not.toBeVisible();
  });

  test("expand session shows papers", async ({ page }) => {
    await page.goto("/history");
    await page.waitForLoadState("networkidle");

    // Click first session to expand
    const firstSession = page.locator(".bg-card").first();
    await firstSession.click();
    await page.waitForTimeout(400);
    await shot(page, "21-history-expanded");
  });

  test("View Output button navigates to output page", async ({ page }) => {
    await page.goto("/history");
    await page.waitForLoadState("networkidle");

    const viewOutputBtn = page.getByRole("button", { name: /View Output/i }).first();
    await viewOutputBtn.click();
    await page.waitForLoadState("networkidle");
    await shot(page, "22-history-view-output");

    await expect(page).toHaveURL(/\/output\//);
  });

  test("delete session works", async ({ page }) => {
    await page.goto("/history");
    await page.waitForLoadState("networkidle");

    const initialCount = await page.locator(".bg-card.border").count();
    const deleteBtn = page.locator("button").filter({ has: page.locator("svg") }).nth(1);
    await deleteBtn.click();
    await page.waitForTimeout(300);
    await shot(page, "23-history-after-delete");
  });

  test("New Research button navigates to dashboard", async ({ page }) => {
    await page.goto("/history");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /New Research/i }).click();
    await page.waitForLoadState("networkidle");
    await shot(page, "24-history-new-research");

    await expect(page).toHaveURL("/");
  });
});

// ─── OUTPUT PAGE ──────────────────────────────────────────────────────────────

test.describe("Output Page", () => {
  test("loads with demo content", async ({ page }) => {
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");
    await shot(page, "25-output-page");

    await expect(page.getByText("Research Output")).toBeVisible();
    await expect(page.getByText("1. Introduction")).toBeVisible();
  });

  test("paper tab shows sections", async ({ page }) => {
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");

    await expect(page.getByText("1. Introduction")).toBeVisible();
    await expect(page.getByText("2. Background and Related Work")).toBeVisible();
    await expect(page.getByText("3. Methodology")).toBeVisible();
    await shot(page, "26-output-paper-tab");
  });

  test("citations tab works", async ({ page }) => {
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /Citations/i }).click();
    await page.waitForTimeout(300);
    await shot(page, "27-output-citations-tab");

    await expect(page.getByText(/Vaswani/)).toBeVisible();
    await expect(page.getByText(/Devlin/)).toBeVisible();
  });

  test("graphs tab shows empty state", async ({ page }) => {
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button", { name: /Graphs/i }).click();
    await page.waitForTimeout(300);
    await shot(page, "28-output-graphs-tab");

    await expect(page.getByText(/No graphs generated/)).toBeVisible();
  });

  test("copy markdown button works", async ({ page }) => {
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");

    // Grant clipboard permissions
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);

    const copyBtn = page.getByRole("button", { name: /Copy MD/i });
    await copyBtn.click();
    await page.waitForTimeout(500);
    await shot(page, "29-output-copy-clicked");

    // Button should change to "Copied"
    await expect(page.getByRole("button", { name: /Copied/i })).toBeVisible();
  });

  test("download button is present", async ({ page }) => {
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("button", { name: /Download/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Word/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /PDF/i })).toBeVisible();
    await shot(page, "30-output-export-buttons");
  });

  test("back button navigates away", async ({ page }) => {
    await page.goto("/history");
    await page.waitForLoadState("networkidle");
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");

    await page.getByRole("button").first().click(); // ArrowLeft back button
    await page.waitForTimeout(500);
    await shot(page, "31-output-back-nav");
  });
});

// ─── SETTINGS PAGE ────────────────────────────────────────────────────────────

test.describe("Settings Page", () => {
  test("loads settings page", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");
    await shot(page, "32-settings-page");

    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Brain Agent" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Worker Agents" })).toBeVisible();
  });

  test("API key inputs are present and masked", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const passwordInputs = page.locator("input[type='password']");
    const count = await passwordInputs.count();
    expect(count).toBeGreaterThan(0);
    await shot(page, "33-settings-api-keys");
  });

  test("eye icon toggles key visibility", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    // Click first eye icon
    const eyeBtn = page.locator("button").filter({ has: page.locator("svg") }).first();
    await eyeBtn.click();
    await page.waitForTimeout(200);
    await shot(page, "34-settings-key-visible");
  });

  test("Connect to Backend button is present", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    await expect(page.getByRole("button", { name: /Connect to Backend/i })).toBeVisible();
    await shot(page, "35-settings-connect-btn");
  });

  test("security note is visible", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    await expect(page.getByText(/Security Note/)).toBeVisible();
    await shot(page, "36-settings-security-note");
  });

  test("save button on API key works", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    // Type into first key input
    const firstInput = page.locator("input[type='password']").first();
    await firstInput.fill("test-api-key-value");

    // Click save
    const saveBtn = page.getByRole("button").filter({ has: page.locator("svg") }).nth(2);
    await saveBtn.click();
    await page.waitForTimeout(500);
    await shot(page, "37-settings-key-saved");
  });
});

// ─── DOCS PAGE ────────────────────────────────────────────────────────────────

test.describe("Docs Page", () => {
  test("loads docs page", async ({ page }) => {
    await page.goto("/docs");
    await page.waitForLoadState("networkidle");
    await shot(page, "38-docs-page");

    await expect(page.getByText("System Architecture")).toBeVisible();
  });

  test("all architecture sections are present", async ({ page }) => {
    await page.goto("/docs");
    await page.waitForLoadState("networkidle");

    await expect(page.getByText("1. High-Level Architecture")).toBeVisible();
    await expect(page.getByText("2. Tech Stack")).toBeVisible();
    await expect(page.getByText("3. API Contract")).toBeVisible();
    await expect(page.getByText("4. RAG Pipeline")).toBeVisible();
    await expect(page.getByText("5. State Machine (LangGraph)")).toBeVisible();
    await expect(page.getByText("6. Connecting This Frontend")).toBeVisible();
    await shot(page, "39-docs-all-sections");
  });
});

// ─── 404 PAGE ─────────────────────────────────────────────────────────────────

test.describe("404 Page", () => {
  test("shows 404 for unknown route", async ({ page }) => {
    await page.goto("/this-route-does-not-exist");
    await page.waitForLoadState("networkidle");
    await shot(page, "40-404-page");

    await expect(page.getByText("404")).toBeVisible();
    await expect(page.getByText(/Page not found/i)).toBeVisible();
  });

  test("return to home link works", async ({ page }) => {
    await page.goto("/this-route-does-not-exist");
    await page.waitForLoadState("networkidle");

    await page.getByRole("link", { name: /Return to Home/i }).click();
    await page.waitForLoadState("networkidle");
    await shot(page, "41-404-return-home");

    await expect(page).toHaveURL("/");
  });
});

// ─── NAVIGATION ───────────────────────────────────────────────────────────────

test.describe("Navigation", () => {
  test("sidebar navigation links work", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const routes = [
      { href: "/papers", text: "My Papers" },
      { href: "/history", text: "Research History" },
      { href: "/settings", heading: "Settings" },
      { href: "/docs", text: "System Architecture" },
    ];

    for (const route of routes) {
      await page.goto(route.href);
      await page.waitForLoadState("networkidle");
      if ("heading" in route) {
        await expect(page.getByRole("heading", { name: route.heading })).toBeVisible();
      } else {
        await expect(page.getByText(route.text)).toBeVisible();
      }
    }
    await shot(page, "42-navigation-all-routes");
  });

  test("page title changes per route", async ({ page }) => {
    const routes = [
      { path: "/", heading: "Agent Pipeline" },
      { path: "/papers", heading: "My Papers" },
      { path: "/history", heading: "Research History" },
      { path: "/settings", heading: "Settings" },
      { path: "/docs", heading: "System Architecture" },
    ];

    for (const r of routes) {
      await page.goto(r.path);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { name: r.heading })).toBeVisible();
    }
    await shot(page, "43-navigation-headings");
  });
});

// ─── RESPONSIVE / MOBILE ──────────────────────────────────────────────────────

test.describe("Responsive Layout", () => {
  test("dashboard renders on mobile viewport", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await shot(page, "44-mobile-dashboard");

    await expect(page.getByText("Agent Pipeline")).toBeVisible();
  });

  test("papers page renders on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/papers");
    await page.waitForLoadState("networkidle");
    await shot(page, "45-mobile-papers");

    await expect(page.getByText("My Papers")).toBeVisible();
  });

  test("output page renders on tablet", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/output/sess-001");
    await page.waitForLoadState("networkidle");
    await shot(page, "46-tablet-output");

    await expect(page.getByText("Research Output")).toBeVisible();
  });
});
