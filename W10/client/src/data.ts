import { QueryClient } from "@tanstack/react-query";
import type { JSONContent } from "@tiptap/core";
export const query = new QueryClient({
  defaultOptions: { queries: { retry: 1 } },
});
export type Room = { id: string; slug: string; name: string };
export type Session = { id: string; name: string; token: string };
export type Variant = {
  width: number;
  height: number;
  kind: string;
  url: string;
};
export type Payload = {
  roomId: string;
  clientMessageId: string;
  body: JSONContent | null;
  attachmentId: string | null;
};
export type Message = Payload & {
  messageId: string;
  roomSeq: string;
  senderName: string;
  senderSessionId: string;
  createdAt: string;
  bodyVersion: number;
  bodyFormat: string;
  variants: Variant[];
};
export type Page = { messages: Message[]; hasMore: boolean };
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(path, init);
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => null))?.message ||
        "Không kết nối được dịch vụ",
    );
  return r.status === 204 ? (undefined as T) : await r.json();
}
export function read<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(sessionStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function write(key: string, value: unknown) {
  sessionStorage.setItem(key, JSON.stringify(value));
}
export const historyPage = (room: string, search: string) =>
  query.fetchQuery({
    queryKey: ["history", room, search],
    queryFn: () => api<Page>("/api/rooms/" + room + "/messages?" + search),
    staleTime: 0,
  });
export function initials(name: string) {
  const words = name.trim().split(/\s+/);
  return (
    words.length === 1
      ? Array.from(words[0]).slice(0, 2).join("")
      : words[0][0] + words.at(-1)![0]
  ).toLocaleUpperCase("vi");
}
