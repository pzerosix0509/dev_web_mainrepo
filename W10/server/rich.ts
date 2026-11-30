import { z } from "zod";
import { bad } from "./config";
export interface Rich {
  type: string;
  text?: string;
  marks?: { type: string; attrs?: { href: string } }[];
  content?: Rich[];
}
const node = z.object({
  type: z.string(),
  text: z.string().optional(),
  marks: z
    .array(
      z.object({
        type: z.string(),
        attrs: z.record(z.string(), z.unknown()).optional(),
      }),
    )
    .optional(),
  content: z.array(z.unknown()).optional(),
});
const children: Record<string, string[]> = {
  doc: ["paragraph", "orderedList", "bulletList"],
  paragraph: ["text", "hardBreak"],
  orderedList: ["listItem"],
  bulletList: ["listItem"],
  listItem: ["paragraph", "orderedList", "bulletList"],
};
export function cleanBody(raw: unknown): Rich | null {
  if (raw == null) return null;
  if (Buffer.byteLength(JSON.stringify(raw)) > 10240)
    throw bad("Nội dung vượt 10 KiB");
  let count = 0,
    visible = false;
  function visit(value: unknown, parent: string, depth: number): Rich {
    if (++count > 512 || depth > 16) throw bad("Tài liệu quá phức tạp");
    const n = node.parse(value);
    if (
      parent === "root" ? n.type !== "doc" : !children[parent]?.includes(n.type)
    )
      throw bad("Cấu trúc đoạn hoặc danh sách sai");
    if (n.type === "text") {
      if (!n.text || n.content) throw bad("Text không hợp lệ");
      visible ||= Boolean(n.text.trim());
      const marks: NonNullable<Rich["marks"]> = [];
      for (const m of n.marks ?? []) {
        if (marks.some((x) => x.type === m.type)) continue;
        if (m.type === "bold" || m.type === "italic")
          marks.push({ type: m.type });
        if (m.type === "link" && typeof m.attrs?.href === "string") {
          try {
            const u = new URL(m.attrs.href);
            if (["http:", "https:"].includes(u.protocol))
              marks.push({ type: "link", attrs: { href: u.href } });
          } catch {
            /* Giữ chữ nếu URL sai. */
          }
        }
      }
      return { type: "text", text: n.text, ...(marks.length ? { marks } : {}) };
    }
    if (
      n.text !== undefined ||
      n.marks ||
      (n.type === "hardBreak" && n.content)
    )
      throw bad("Node không hợp lệ");
    const content = (n.content ?? []).map((x) => visit(x, n.type, depth + 1));
    if (
      (["orderedList", "bulletList", "doc"].includes(n.type) &&
        !content.length) ||
      (n.type === "listItem" && content[0]?.type !== "paragraph")
    )
      throw bad("Thiếu nội dung bắt buộc");
    return { type: n.type, ...(content.length ? { content } : {}) };
  }
  const result = visit(raw, "root", 0);
  return visible ? result : null;
}
