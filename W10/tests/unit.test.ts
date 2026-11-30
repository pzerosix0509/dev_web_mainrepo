import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { cleanBody } from "../server/rich";
import { variants } from "../server/media";
import { initials } from "../client/src/data";
const doc = (text: string, marks: unknown[] = []) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text, marks }] }],
});
describe("Nội dung tin", () => {
  it("lọc thuộc tính và URL, giữ chữ", () => {
    const body = cleanBody(
      doc("Ví dụ", [
        { type: "link", attrs: { href: "mailto:hello@example.org" } },
        { type: "bold", attrs: { title: "demo" } },
      ]),
    );
    expect(body?.content?.[0].content?.[0]).toEqual({
      type: "text",
      text: "Ví dụ",
      marks: [{ type: "bold" }],
    });
  });
  it("chấp nhận HTTP(S)", () =>
    expect(
      JSON.stringify(
        cleanBody(
          doc("Link", [
            { type: "link", attrs: { href: "https://example.org" } },
          ]),
        ),
      ),
    ).toContain("https://example.org/"));
  it("giới hạn UTF-8, shape và nội dung rỗng", () => {
    expect(() => cleanBody(doc("à".repeat(5400)))).toThrow();
    expect(() =>
      cleanBody({ type: "doc", content: [{ type: "listItem" }] }),
    ).toThrow();
    expect(cleanBody(doc("  "))).toBeNull();
  });
  it("tạo avatar theo tên", () => {
    expect(initials("An Nguyễn")).toBe("AN");
    expect(initials("Bình")).toBe("BÌ");
  });
});
describe("Ảnh", () => {
  const make = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 4, background: "#82aadd88" } })
      .png()
      .toBuffer();
  it("ảnh dọc không upscale, dùng chiều rộng thật", async () => {
    const parts = await variants(
      await make(1000, 2000),
      "test.png",
      "image/png",
    );
    expect(parts.map((v) => [v.width, v.height])).toEqual([
      [240, 480],
      [480, 960],
      [800, 1600],
    ]);
  });
  it("ảnh nhỏ chỉ có một bản, có alpha", async () => {
    const parts = await variants(await make(32, 24), "test.png", "image/png");
    expect(parts).toHaveLength(1);
    expect((await sharp(parts[0].data).metadata()).hasAlpha).toBe(true);
  });
  it("từ chối giả đuôi, mime, kích thước, ảnh bị cắt", async () => {
    const data = await make(900, 650);
    await expect(
      variants(Buffer.from("fixture only"), "a.jpg", "image/jpeg"),
    ).rejects.toThrow();
    await expect(variants(data, "a.jpg", "image/jpeg")).rejects.toThrow();
    await expect(variants(data, "a.png", "image/webp")).rejects.toThrow();
    await expect(
      variants(
        data.subarray(0, Math.floor(data.length / 2)),
        "a.png",
        "image/png",
      ),
    ).rejects.toThrow();
    await expect(
      variants(await make(6001, 1), "a.png", "image/png"),
    ).rejects.toThrow();
  });
  it("xoay theo EXIF và loại metadata", async () => {
    const src = await sharp(await make(100, 60))
      .jpeg()
      .withMetadata({ orientation: 6 })
      .withExif({ IFD0: { Artist: "Test" } })
      .toBuffer();
    const [part] = await variants(src, "exif.jpg", "image/jpeg");
    expect([part.width, part.height]).toEqual([60, 100]);
    expect((await sharp(part.data).metadata()).exif).toBeUndefined();
  });
});
