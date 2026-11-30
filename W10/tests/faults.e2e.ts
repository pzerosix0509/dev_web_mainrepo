import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { db, env, root } from "../server/config";
const url = "http://localhost:3017";
let child: ChildProcess | undefined;
async function start(mode: string) {
  child = spawn(process.execPath, ["--import", "tsx", "server/main.ts"], {
    cwd: root(""),
    env: {
      ...env,
      NODE_ENV: "test",
      PORT: "3017",
      ORIGINS: url,
      TEST_FAULT: mode,
    },
    stdio: "ignore",
    windowsHide: true,
  });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("Máy chủ QA không khởi động được");
    if (
      await fetch(url + "/api/rooms")
        .then((r) => r.ok)
        .catch(() => false)
    )
      return;
    await delay(150);
  }
  throw Error("Timeout máy chủ QA");
}
async function stop() {
  if (child && child.exitCode === null) {
    const closed = once(child, "exit");
    child.kill();
    await closed;
  }
  child = undefined;
}
test.afterAll(async () => {
  await stop();
});
test("rollback hiển thị tại bong bóng, retry sau restart và mất ACK sau commit", async ({
  browser,
}) => {
  test.setTimeout(90000);
  test.skip(!env.DATABASE_URL?.includes("w10_test"), "Dùng DB test riêng");
  await start("db");
  const page = await browser.newPage();
  const observer = await browser.newPage();
  for (const [tab, name] of [
    [page, "An"],
    [observer, "Bình"],
  ] as const) {
    await tab.goto(url);
    await tab.getByLabel("Tên hiển thị").fill(name);
    await tab.getByText("Phòng Chung", { exact: true }).click();
    await tab.getByRole("button", { name: "Tham gia trò chuyện" }).click();
    await expect(tab.getByText("Đã kết nối", { exact: true })).toBeVisible();
  }
  const text = "ACK " + randomUUID();
  await page.getByRole("textbox", { name: "Nội dung tin nhắn" }).fill(text);
  await page.getByRole("button", { name: "Gửi", exact: true }).click();
  await expect(page.getByText(/Gửi thất bại/)).toBeVisible();
  await expect(observer.getByText(text, { exact: true })).toHaveCount(0);
  await page.screenshot({ path: root("evidence/gui-that-bai.png") });
  await stop();
  await start("ack");
  await expect(page.getByText("Đã kết nối", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Thử lại", exact: true }).click();
  await expect(observer.getByText(text, { exact: true })).toBeVisible();
  const row = page.locator("article").filter({ hasText: text });
  await expect(row.getByText("Đã gửi")).toBeVisible();
  await expect(row).toHaveCount(1);
  const count = await db.query(
    "SELECT count(*)::int AS n FROM messages WHERE body_json #>> '{content,0,content,0,text}'=$1",
    [text],
  );
  expect(count.rows[0].n).toBe(1);
  await stop();
  await page.close();
  await observer.close();
});
