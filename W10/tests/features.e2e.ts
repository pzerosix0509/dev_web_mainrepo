import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { root, db, env } from "../server/config";
import { save } from "../server/messages";
import { mkdir } from "node:fs/promises";
const general = "Phòng Chung";
async function enter(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("Tên hiển thị").fill(name);
  await page.getByText(general, { exact: true }).click();
  await page.getByRole("button", { name: "Tham gia trò chuyện" }).click();
  await expect(page.getByText("Đã kết nối", { exact: true })).toBeVisible();
}
test.afterAll(async () => {
  await db.end();
});
test("bản nháp, lỗi ảnh, rich text và ảnh dọc qua reload", async ({ page }) => {
  await mkdir(root("evidence"), { recursive: true });
  await page.goto("/");
  await page.screenshot({ path: root("evidence/vao-phong.png") });
  await enter(page, "An Nguyễn");
  const box = page.getByRole("textbox", { name: "Nội dung tin nhắn" });
  const draft = "Thảo luận " + randomUUID();
  await box.fill(draft);
  await page
    .locator("input[type=file]")
    .setInputFiles(root("fixtures/fake.jpg"));
  await expect(page.getByText("Định dạng ảnh không khớp")).toBeVisible();
  await expect(box).toHaveText(draft);
  await page.getByRole("button", { name: "Bỏ ảnh" }).click();
  await page.getByRole("button", { name: "Phòng Học tập" }).click();
  await expect(box).toHaveText("");
  await page.getByRole("button", { name: general }).click();
  await expect(box).toHaveText(draft);
  await box.focus();
  await page.keyboard.press("Control+a");
  await page.getByRole("button", { name: "Đậm", exact: true }).click();
  await page
    .locator("input[type=file]")
    .setInputFiles(root("fixtures/portrait.png"));
  await expect(page.getByText("Đã tải", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Gửi", exact: true }).click();
  const msg = page.locator("article").filter({ hasText: draft });
  await expect(msg.locator("strong")).toHaveText(draft);
  await expect(msg.getByText("Đã gửi")).toBeVisible();
  await page.reload();
  await expect(msg.locator("strong")).toHaveText(draft);
  const photo = msg.locator("img");
  await expect(photo).toHaveAttribute("srcset", /240w.*480w.*800w/);
  await expect
    .poll(() =>
      photo.evaluate(
        (el: HTMLImageElement) => el.complete && el.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await page.screenshot({ path: root("evidence/chat-anh.png") });
});
test("mobile chọn phòng bằng bàn phím và quay lại", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, "Bình");
  await page
    .getByRole("button", { name: "Quay về danh sách phòng" })
    .press("Enter");
  await page.getByRole("button", { name: "Phòng Học tập" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: "Phòng Học tập" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Gửi", exact: true }),
  ).toBeVisible();
});
test("phân trang 65 tin, giữ vị trí và chỉ báo tin mới", async ({ page }) => {
  test.skip(!env.DATABASE_URL?.includes("w10_test"), "Dùng DB test riêng");
  const room = (await db.query("SELECT id FROM rooms WHERE slug='general'"))
    .rows[0].id;
  const guest = { id: randomUUID(), name: "QA lịch sử" };
  const text = "Lịch sử " + randomUUID();
  async function seed(i: number) {
    const body = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: text + " " + i }],
        },
      ],
    };
    return save(room, guest, randomUUID(), body, null);
  }
  for (let i = 0; i < 65; i++) await seed(i);
  const paths: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/messages?")) paths.push(r.url());
  });
  await enter(page, "Chi");
  await expect(page.locator("article[data-message]")).toHaveCount(30);
  const first = page.locator("article[data-message]").first();
  const anchor = await first.getAttribute("data-message");
  await first.scrollIntoViewIfNeeded();
  await expect
    .poll(() => paths.some((p) => p.includes("beforeSeq")))
    .toBe(true);
  await expect(page.locator("article[data-message]")).toHaveCount(60);
  await expect(
    page.locator('[data-message="' + anchor + '"]'),
  ).toBeInViewport();
  await seed(65);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    page.getByRole("button", { name: "Tin nhắn mới" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Tin nhắn mới" }).click();
  await expect(page.getByText(text + " 65", { exact: true })).toBeInViewport();
});
