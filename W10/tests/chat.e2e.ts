import { test, expect, type Page } from "@playwright/test";
import { root } from "../server/config";
import { mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
async function enter(page: Page, name: string, room: string) {
  await page.goto("/");
  await page.getByLabel("Tên hiển thị").fill(name);
  await page.getByText(room, { exact: true }).click();
  await page.getByRole("button", { name: "Tham gia trò chuyện" }).click();
  await expect(page.getByText("Đã kết nối", { exact: true })).toBeVisible();
}
test("ba tab, cách ly, đổi phòng, reload và reconnect", async ({ browser }) => {
  await mkdir(root("evidence"), { recursive: true });
  const contexts = await Promise.all(
    [0, 1, 2].map(() =>
      browser.newContext({
        recordVideo: {
          dir: root("test-results/videos"),
          size: { width: 960, height: 720 },
        },
        viewport: { width: 960, height: 720 },
        baseURL: process.env.E2E_URL || "http://localhost:5174",
      }),
    ),
  );
  const [a, b, c] = await Promise.all(contexts.map((ctx) => ctx.newPage()));
  test.setTimeout(90000);
  const history: string[] = [];
  b.on("request", (req) => history.push(req.url()));
  await b.addInitScript(() => {
    const Original = window.WebSocket;
    window.WebSocket = class extends Original {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols);
        if (new URL(url, location.href).pathname !== "/ws") return;
        window.addEventListener("qa-disconnect", () => this.close(), {
          once: true,
        });
      }
    };
  });
  const message = "Kiểm tra " + randomUUID();
  try {
    await Promise.all([
      enter(a, "An Nguyễn", "Phòng Chung"),
      enter(b, "Bình", "Phòng Chung"),
      enter(c, "Chi", "Phòng Học tập"),
    ]);
    await a.getByRole("textbox", { name: "Nội dung tin nhắn" }).fill(message);
    await a.getByRole("button", { name: "Gửi", exact: true }).click();
    await expect(b.getByText(message, { exact: true })).toBeVisible();
    await expect(c.getByText(message, { exact: true })).toHaveCount(0);
    await c.getByRole("button", { name: "Phòng Chung" }).click();
    await expect(c.getByText(message, { exact: true })).toBeVisible();
    await b.reload();
    await expect(b.getByText(message, { exact: true })).toHaveCount(1);
    await expect(b.getByText("Đã kết nối", { exact: true })).toBeVisible();
    await contexts[1].setOffline(true);
    await b.evaluate(() => window.dispatchEvent(new Event("qa-disconnect")));
    await expect(
      b.getByText("Đang kết nối lại", { exact: true }),
    ).toBeVisible();
    const next = message + " bù";
    await a.getByRole("textbox", { name: "Nội dung tin nhắn" }).fill(next);
    await a.getByRole("button", { name: "Gửi", exact: true }).click();
    await expect(a.getByText(next, { exact: true })).toBeVisible();
    await expect(b.getByText(next, { exact: true })).toHaveCount(0);
    await contexts[1].setOffline(false);
    await b.bringToFront();
    await expect(b.getByText(next, { exact: true })).toHaveCount(1, {
      timeout: 30000,
    });
    expect(history.some((path) => path.includes("afterSeq="))).toBe(true);
  } finally {
    await Promise.all(contexts.map((ctx) => ctx.close()));
    await Promise.all(
      [a, b, c].map((tab, i) =>
        tab
          .video()
          ?.saveAs(root("evidence/tab-" + ["an", "binh", "chi"][i] + ".webm")),
      ),
    );
  }
});

