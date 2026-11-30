import type { JSONContent } from "@tiptap/core";
import { Fragment, type ReactNode } from "react";
export function Rich({ node }: { node: JSONContent | null }): ReactNode {
  if (!node) return null;
  if (node.type === "text") {
    let value: ReactNode = node.text;
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") value = <strong>{value}</strong>;
      if (mark.type === "italic") value = <em>{value}</em>;
      if (mark.type === "link") {
        try {
          const url = new URL(String(mark.attrs?.href));
          if (["http:", "https:"].includes(url.protocol))
            value = (
              <a href={url.href} target="_blank" rel="noopener noreferrer">
                {value}
              </a>
            );
        } catch {
          /* Giữ chữ khi URL không đọc được. */
        }
      }
    }
    return value;
  }
  if (node.type === "hardBreak") return <br />;
  const tags = {
    doc: Fragment,
    paragraph: "p",
    bulletList: "ul",
    orderedList: "ol",
    listItem: "li",
  } as const;
  const Tag = tags[node.type as keyof typeof tags];
  return Tag ? (
    <Tag>
      {node.content?.map((n, i) => (
        <Rich key={i} node={n} />
      ))}
    </Tag>
  ) : null;
}
