import { useEffect, useRef, useState } from "react";
import { historyPage, read, write } from "./data";
import type { Message, Payload, Session } from "./data";
export type Pending = {
  payload: Payload;
  state: "Đang gửi" | "Chưa xác nhận" | "Gửi thất bại";
  error?: string;
  createdAt: string;
};
type Cache = {
  rows: Map<string, Message>;
  cursor: bigint | null;
  more: boolean;
};
const cache = new Map<string, Cache>();
export function useRoom(room: string, session: Session) {
  const key = "outbox/" + session.id + "/" + room;
  const [store] = useState(() => {
    let entry = cache.get(room);
    if (!entry) {
      entry = { rows: new Map(), cursor: null, more: false };
      cache.set(room, entry);
    }
    return entry;
  });
  const [, render] = useState(0);
  const redraw = () => render((n) => n + 1);
  const [status, setStatus] = useState("Đang kết nối");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Pending[]>(() =>
    read<Pending[]>(key, []).map((p) => ({
      ...p,
      state: p.state === "Gửi thất bại" ? p.state : "Chưa xác nhận",
    })),
  );
  const box = useRef(pending);
  const socket = useRef<WebSocket | null>(null);
  const ready = useRef(false);
  const pageBusy = useRef(false);
  function persist(next: Pending[]) {
    write(key, next);
    box.current = next;
    setPending(next);
  }
  function transmit(p: Payload) {
    const ws = socket.current;
    if (!ready.current || ws?.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "message.send", ...p }));
    persist(
      box.current.map((it) =>
        it.payload.clientMessageId === p.clientMessageId
          ? { ...it, state: "Đang gửi", error: "" }
          : it,
      ),
    );
  }
  function enqueue(p: Payload) {
    persist([
      ...box.current,
      {
        payload: p,
        state: "Chưa xác nhận",
        createdAt: new Date().toISOString(),
      },
    ]);
    transmit(p);
  }
  function merge(msgs: Message[]) {
    for (const m of msgs) if (m.roomId === room) store.rows.set(m.roomSeq, m);
    if (store.cursor !== null) {
      while (store.rows.has(String(store.cursor + 1n))) store.cursor++;
    }
    const confirmed = new Set(
      msgs
        .filter((m) => m.senderSessionId === session.id)
        .map((m) => m.clientMessageId),
    );
    if (box.current.some((p) => confirmed.has(p.payload.clientMessageId)))
      persist(
        box.current.filter((p) => !confirmed.has(p.payload.clientMessageId)),
      );
    redraw();
  }
  useEffect(() => {
    let closed = false;
    let attempt = 0;
    let generation = 0;
    let retry: ReturnType<typeof setTimeout>;
    let joinId = "";
    let joinDeadline: ReturnType<typeof setTimeout>;
    function limitWait(ws: WebSocket) {
      clearTimeout(joinDeadline);
      joinDeadline = setTimeout(() => ws.close(), 12000);
    }
    function connect() {
      if (closed) return;
      const ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/ws",
      );
      socket.current = ws;
      limitWait(ws);
      const current = () =>
        !closed && socket.current === ws && ws.readyState === WebSocket.OPEN;
      function join() {
        if (!current()) return;
        ready.current = false;
        limitWait(ws);
        joinId = crypto.randomUUID();
        ws.send(
          JSON.stringify({
            type: "room.join",
            roomId: room,
            requestId: joinId,
          }),
        );
      }
      ws.onopen = () =>
        ws.send(JSON.stringify({ type: "auth", token: session.token }));
      ws.onmessage = async ({ data }) => {
        if (!current()) return;
        const f = JSON.parse(data);
        if (f.type === "auth.ok") {
          join();
          return;
        }
        if (f.type === "room.joined" && f.requestId === joinId) {
          clearTimeout(joinDeadline);
          const id = ++generation;
          const valid = () => current() && id === generation;
          const high = BigInt(f.highWaterSeq);
          try {
            if (store.cursor === null) {
              const page = await historyPage(room, "untilSeq=" + high);
              if (!valid()) return;
              store.more = page.hasMore;
              store.cursor = page.messages.length
                ? BigInt(page.messages[0].roomSeq) - 1n
                : high;
              merge(page.messages);
            }
            while (store.cursor !== null && store.cursor < high) {
              const page = await historyPage(
                room,
                "afterSeq=" + store.cursor + "&untilSeq=" + high,
              );
              if (!valid()) return;
              if (!page.messages.length)
                throw Error("Lịch sử thiếu khoảng tin");
              merge(page.messages);
            }
            ready.current = true;
            attempt = 0;
            setError("");
            setStatus("Đã kết nối");
            for (const p of box.current)
              if (p.state !== "Gửi thất bại") transmit(p.payload);
          } catch (e) {
            if (valid()) {
              setError((e as Error).message);
              ws.close();
            }
          }
        }
        if (f.type === "message.ack" || f.type === "message.created") {
          merge([f.message]);
          if (
            ready.current &&
            store.cursor !== null &&
            BigInt(f.message.roomSeq) > store.cursor
          )
            join();
        }
        if (f.type === "error") {
          if (f.clientMessageId) {
            persist(
              box.current.map((p) =>
                p.payload.clientMessageId === f.clientMessageId
                  ? { ...p, state: "Gửi thất bại", error: f.message }
                  : p,
              ),
            );
          } else {
            setError(f.message);
            if (f.code === "SESSION") {
              closed = true;
              setStatus("Phiên hết hạn");
            }
            ws.close();
          }
        }
      };
      ws.onclose = () => {
        if (socket.current !== ws) return;
        clearTimeout(joinDeadline);
        if (closed) return;
        ready.current = false;
        setStatus("Đang kết nối lại");
        persist(
          box.current.map((p) =>
            p.state === "Đang gửi" ? { ...p, state: "Chưa xác nhận" } : p,
          ),
        );
        retry = setTimeout(connect, Math.min(10000, 500 * 2 ** attempt++));
      };
    }
    const sync = () => {
      if (document.hidden || !ready.current) return;
      const ws = socket.current;
      if (ws?.readyState === 1) {
        persist(
          box.current.map((p) =>
            p.state === "Đang gửi" ? { ...p, state: "Chưa xác nhận" } : p,
          ),
        );
        ready.current = false;
        limitWait(ws);
        joinId = crypto.randomUUID();
        ws.send(
          JSON.stringify({
            type: "room.join",
            roomId: room,
            requestId: joinId,
          }),
        );
      }
    };
    function online() {
      if (closed) return;
      if (socket.current?.readyState === WebSocket.OPEN) {
        sync();
        return;
      }
      clearTimeout(retry);
      socket.current?.close();
      connect();
    }
    window.addEventListener("online", online);
    connect();
    const timer = setInterval(sync, 15000);
    document.addEventListener("visibilitychange", sync);
    return () => {
      closed = true;
      generation++;
      clearTimeout(retry);
      clearTimeout(joinDeadline);
      clearInterval(timer);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", sync);
      ready.current = false;
      socket.current?.close();
    };
  }, [room, session.token]);
  async function older() {
    if (!store.more || pageBusy.current) return false;
    pageBusy.current = true;
    try {
      const oldest = rows[0].roomSeq;
      const page = await historyPage(room, "beforeSeq=" + oldest);
      store.more = page.hasMore;
      merge(page.messages);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      pageBusy.current = false;
    }
  }
  const rows = Array.from(store.rows.values())
    .filter((m) => store.cursor !== null && BigInt(m.roomSeq) <= store.cursor)
    .sort((a, b) => (BigInt(a.roomSeq) < BigInt(b.roomSeq) ? -1 : 1));
  return {
    rows,
    status,
    error,
    pending,
    enqueue,
    older,
    more: store.more,
    retry: transmit,
    drop: (id: string) =>
      persist(box.current.filter((p) => p.payload.clientMessageId !== id)),
  };
}

