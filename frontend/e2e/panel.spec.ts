import { test, expect } from "@playwright/test";

// The Panel is fed by SSE. We serve a canned stream so the test is deterministic and needs no backend,
// and cover: worker grid, state badges, rate-limit countdown, 4-column jobs board, live feed, source config.
const now = Date.now() / 1000;
const status = {
  workers: [
    { id: "worker-1", type: "celery", state: "working", current_job_id: "j2", last_heartbeat: now - 1, rate_limit_reset_at: null },
    { id: "worker-2", type: "celery", state: "stopped", current_job_id: null, last_heartbeat: now - 30, rate_limit_reset_at: null },
    { id: "worker-3", type: "celery", state: "rate_limited", current_job_id: null, last_heartbeat: now - 1, rate_limit_reset_at: now + 90 },
  ],
  jobs: [
    { id: "j1", title: "Paper on graphene", state: "waiting", worker_id: null, claimed_at: null, attempts: 1, result_summary: null, error: "worker worker-2 died" },
    { id: "j2", title: "Paper on CRISPR", state: "in_progress", worker_id: "worker-1", claimed_at: now - 5, attempts: 0, result_summary: null, error: null },
    { id: "j3", title: "Paper on solar cells", state: "done", worker_id: "worker-1", claimed_at: now - 60, attempts: 0, result_summary: "Paper complete - 4200 words", error: null },
    { id: "j4", title: "Paper on fusion", state: "failed", worker_id: "worker-2", claimed_at: now - 90, attempts: 3, result_summary: null, error: "failed after 3 attempts" },
  ],
  events: [
    { id: 1, ts: now - 8, level: "error", kind: "worker_stopped", worker_id: "worker-2", job_id: null, message: "Worker worker-2 stopped (heartbeat lost)" },
    { id: 2, ts: now - 7, level: "warn", kind: "job_requeued", worker_id: "worker-2", job_id: "j1", message: "Job 'Paper on graphene' back to waiting" },
    { id: 3, ts: now - 2, level: "info", kind: "job_done", worker_id: "worker-1", job_id: "j3", message: "worker-1 finished: Paper complete - 4200 words" },
  ],
};

test.describe("Panel", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("panel_sources", JSON.stringify([{ name: "Scrivio", url: "http://panel.test" }])));
    await page.route("http://panel.test/api/panel/stream", (route) =>
      route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*", "cache-control": "no-cache" },
        body: `retry: 600000\nevent: status\ndata: ${JSON.stringify(status)}\n\n`,
      }));
  });

  test("shows workers, jobs board and live feed from the SSE stream", async ({ page }) => {
    await page.goto("/panel", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: "Operations Panel" })).toBeVisible();

    await expect(page.getByTestId("state-worker-1")).toHaveText("working");
    await expect(page.getByTestId("state-worker-2")).toHaveText("stopped");
    await expect(page.getByTestId("state-worker-3")).toHaveText("rate limited");
    await expect(page.getByTestId("worker-worker-1")).toContainText("Paper on CRISPR");
    await expect(page.getByTestId("reset-worker-3")).toContainText(/1m \d+s/);        // rate-limit countdown

    await expect(page.getByTestId("col-waiting").getByTestId("job-j1")).toBeVisible();
    await expect(page.getByTestId("col-in_progress").getByTestId("job-j2")).toBeVisible();
    await expect(page.getByTestId("col-done").getByTestId("job-j3")).toBeVisible();
    await expect(page.getByTestId("col-failed").getByTestId("job-j4")).toBeVisible();

    await expect(page.getByTestId("feed")).toContainText("Worker worker-2 stopped (heartbeat lost)");
    await expect(page.getByTestId("source-Scrivio")).toBeVisible();
  });

  test("heartbeat age keeps ticking without new server data", async ({ page }) => {
    await page.goto("/panel", { waitUntil: "domcontentloaded" });
    const card = page.getByTestId("worker-worker-1");
    await expect(card).toContainText(/Heartbeat: \d+s ago/);
    const first = Number((await card.innerText()).match(/Heartbeat: (\d+)s ago/)![1]);
    await page.waitForTimeout(2500);
    const later = Number((await card.innerText()).match(/Heartbeat: (\d+)s ago/)![1]);
    expect(later).toBeGreaterThan(first);
  });

  test("a second backend (Foreman) can be added as a source", async ({ page }) => {
    await page.route("http://foreman.test/api/panel/stream", (route) =>
      route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream", "access-control-allow-origin": "*" },
        body: `retry: 600000\nevent: status\ndata: ${JSON.stringify({ workers: [{ id: "foreman-w1", type: "generic", state: "idle", current_job_id: null, last_heartbeat: now, rate_limit_reset_at: null }], jobs: [], events: [] })}\n\n`,
      }));
    await page.goto("/panel", { waitUntil: "domcontentloaded" });
    await page.getByPlaceholder("Name").fill("Foreman");
    await page.getByPlaceholder("http://host:port").fill("http://foreman.test");
    await page.getByRole("button", { name: "Add source" }).click();
    await expect(page.getByTestId("worker-foreman-w1")).toBeVisible();
    await expect(page.getByTestId("worker-worker-1")).toBeVisible();    // one Panel, both systems
  });
});
