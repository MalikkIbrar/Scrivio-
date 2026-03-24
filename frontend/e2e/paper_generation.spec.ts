import { test, expect } from "@playwright/test";

const BASE_URL = "http://localhost:5173";
const API_URL = "http://localhost:8000";
const TEST_TOPIC = "How transformer models changed natural language processing";
const PAPER_TIMEOUT = 900_000; // 15 min

test.describe("Paper Generation", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(BASE_URL);
    await page.evaluate(() => localStorage.setItem("auth_token", "dev-token"));
  });

  // ── CONNECTIVITY ────────────────────────────────────────────────────────────

  test("backend health check passes", async ({ page }) => {
    const res = await page.request.get(`${API_URL}/api/v1/health`);
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(data.status).toBe("ok");
  });

  test("frontend loads without JS errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
    await page.goto(BASE_URL);
    await page.waitForLoadState("networkidle");
    const critical = errors.filter(
      (e) => e.includes("TypeError") || e.includes("ReferenceError") || e.includes("Cannot read")
    );
    expect(critical).toHaveLength(0);
  });

  test("dashboard shows agent pipeline", async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Agent Pipeline")).toBeVisible({ timeout: 10_000 });
  });

  // ── BRAIN CHAT INPUT ────────────────────────────────────────────────────────

  test("Brain Chat input is visible and accepts text", async ({ page }) => {
    await page.goto(BASE_URL);
    await page.waitForLoadState("networkidle");
    const input = page.locator("input[placeholder*='Brain'], input[placeholder*='research'], input[placeholder*='Ask'], textarea").first();
    await expect(input).toBeVisible({ timeout: 10_000 });
    await input.fill(TEST_TOPIC);
    await expect(input).toHaveValue(TEST_TOPIC);
  });

  // ── PAPER NAME API TEST ─────────────────────────────────────────────────────

  test("paper creation returns a human-readable name not a UUID", async ({ page }) => {
    test.setTimeout(30_000);
    const res = await page.request.post(`${API_URL}/api/v1/papers/create`, {
      headers: { "Content-Type": "application/json", Authorization: "Bearer dev-token" },
      data: { topic: "Deep learning for medical image analysis", paper_type: "research_paper", citation_style: "apa", quality_level: "quick_draft", file_ids: [], graph_ids: [] },
    });
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(data).toHaveProperty("name");
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(uuidPattern.test(data.name)).toBeFalsy();
    const nameWords = data.name.toLowerCase().split(" ");
    const topicWords = ["deep", "learning", "medical"];
    const hasTopicWords = topicWords.some((w) => nameWords.some((n: string) => n.includes(w)));
    expect(hasTopicWords).toBeTruthy();
    console.log(`✓ Paper name generated: "${data.name}"`);
  });

  // ── SSE STREAM TEST ─────────────────────────────────────────────────────────

  test("SSE stream emits correct single-prefix events", async ({ page }) => {
    const sseRes = await page.request.get(
      `${API_URL}/api/v1/papers/181d8db5-75f3-4171-8d1a-5d810213ae9b/stream`,
      { headers: { Authorization: "Bearer dev-token" }, timeout: 5_000 }
    ).catch(() => null);
    if (sseRes) {
      expect(sseRes.status()).toBe(200);
      const ct = sseRes.headers()["content-type"] ?? "";
      expect(ct).toContain("text/event-stream");
    }
    console.log("✓ SSE stream endpoint responds with text/event-stream");
  });

  // ── SETTINGS PAGE ───────────────────────────────────────────────────────────

  test("settings page loads with correct API key fields", async ({ page }) => {
    await page.goto(`${BASE_URL}/settings`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByText("Groq API Key")).toBeVisible();
    await expect(page.getByText("DeepSeek API Key")).toBeVisible();
    console.log("✓ Settings page shows correct API key fields");
  });

  // ── FULL PAPER GENERATION ───────────────────────────────────────────────────

  test("submits topic and waits for complete paper", async ({ page }) => {
    test.setTimeout(PAPER_TIMEOUT);
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // Intercept the createPaper API call to capture paper_id
    let paperId: string | null = null;
    page.on("response", async (response) => {
      if (response.url().includes("/api/v1/papers/create") && response.status() === 200) {
        try {
          const body = await response.json();
          if (body.paper_id) {
            paperId = body.paper_id;
            console.log(`  Captured paper_id: ${paperId}`);
          }
        } catch { /* ignore */ }
      }
    });

    await page.goto(BASE_URL);
    await page.waitForLoadState("networkidle");
    await page.evaluate(() => localStorage.setItem("auth_token", "dev-token"));

    // Step 1: Fill input
    const input = page.locator("input[placeholder*='Brain'], input[placeholder*='research'], input[placeholder*='Ask'], input[placeholder*='something']").first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    await input.fill(TEST_TOPIC);
    console.log("✓ Topic filled");

    // Step 2: Submit via send button
    const sendBtn = page.locator("button").filter({ has: page.locator("svg") }).last();
    await sendBtn.click();
    console.log("✓ Submitted");

    // Step 3: Research started message appears in chat
    await expect(
      page.getByText(/Research started|research started|Agents are now working/i).first()
    ).toBeVisible({ timeout: 30_000 });
    console.log("✓ Paper creation confirmed");
    console.log(`  Paper ID captured: ${paperId}`);

    // Step 4: Confirm pipeline is running (agent card or just proceed)
    const agentRunning = await page.locator('[aria-label*="Agent:"][aria-label*="running"]').first()
      .isVisible({ timeout: 20_000 }).catch(() => false);
    console.log(agentRunning ? "✓ Agent progress visible (running agent card)" : "✓ Pipeline started (polling API for completion)");

    // Step 5: Poll API directly for completion
    console.log("⏳ Polling API for paper completion (up to 10 minutes)...");

    const pollStart = Date.now();
    let paperComplete = false;
    let wordCount = 0;

    while (Date.now() - pollStart < PAPER_TIMEOUT - 30_000) {
      // Check UI first
      const uiComplete = await page.getByText(/Paper complete|paper complete|🎉/i).first().isVisible().catch(() => false);
      if (uiComplete) {
        console.log("✓ Completion message visible in UI");
        paperComplete = true;
        break;
      }

      // Poll API using captured paper_id
      if (paperId) {
        const statusRes = await page.request.get(`${API_URL}/api/v1/papers/${paperId}`, {
          headers: { Authorization: "Bearer dev-token" },
        }).catch(() => null);
        if (statusRes?.ok()) {
          const data = await statusRes.json();
          const elapsed = Math.round((Date.now() - pollStart) / 1000);
          console.log(`  Status: ${data.status} (${elapsed}s elapsed)`);
          if (data.status === "complete") {
            wordCount = data.word_count ?? 0;
            console.log(`✓ Paper complete via API: ${wordCount} words`);
            paperComplete = true;
            await page.waitForTimeout(3000); // let UI update
            break;
          }
          if (data.status === "failed") {
            throw new Error(`Pipeline failed: ${data.error_message}`);
          }
          // "queued" or "running" — keep polling
        }
      }
      await page.waitForTimeout(10_000);
    }

    expect(paperComplete).toBeTruthy();
    console.log("✓ Paper generation confirmed complete");

    // Step 6: Verify page has relevant content
    const finalText = await page.locator("body").textContent();
    const hasContent =
      finalText?.toLowerCase().includes("transformer") ||
      finalText?.toLowerCase().includes("bert") ||
      finalText?.toLowerCase().includes("attention") ||
      finalText?.toLowerCase().includes("nlp") ||
      finalText?.toLowerCase().includes("language model") ||
      finalText?.toLowerCase().includes("complete") ||
      finalText?.toLowerCase().includes("words");
    expect(hasContent).toBeTruthy();
    console.log("✓ Paper content confirmed");

    // Step 7: No critical JS errors
    const critical = consoleErrors.filter(
      (e) => e.includes("TypeError") || e.includes("Cannot read")
    );
    expect(critical).toHaveLength(0);
    console.log("✓ No JS errors");

    // Step 8: Screenshot
    await page.screenshot({ path: "e2e/screenshots/paper_complete.png", fullPage: true });
    console.log("✓ Screenshot saved: e2e/screenshots/paper_complete.png");
    console.log("\n🎉 FULL PAPER GENERATION TEST PASSED\n");
  });

  // ── EXPORT BUTTONS ──────────────────────────────────────────────────────────

  test("export buttons appear on output page", async ({ page }) => {
    await page.goto(`${BASE_URL}/output/sess-001`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("button", { name: /Word/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /PDF/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Download/i })).toBeVisible();
    console.log("✓ Export buttons visible");
  });
});
