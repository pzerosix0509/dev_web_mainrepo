import { it, expect, beforeAll, afterAll } from "vitest";
import WebSocket from "ws";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { db, env } from "../server/config";
const base = env.QA_URL || "http://localhost:3012";
let room: string;
let other: string;
let token: string;
const connections: WebSocket[] = [];
async function connect() {
  const ws = new WebSocket(base.replace("http", "ws") + "/ws", {
    origin: base,
  });
  connections.push(ws);
  await new Promise<void>((yes, no) => {
    ws.once("open", yes);
    ws.once("error", no);
  });
  async function request(frame: object) {
    const response = new Promise<any>((yes, no) => {
      const timer = setTimeout(() => no(Error("WS timeout")), 5000);
      ws.once("message", (data) => {
        clearTimeout(timer);
        yes(JSON.parse(data.toString()));
      });
    });
    ws.send(JSON.stringify(frame));
    return response;
  }
  await request({ type: "auth", token });
  return request;
}
beforeAll(async () => {
  if (!env.DATABASE_URL?.includes("w10_test")) throw Error("Yêu cầu DB test");
  const rooms = await (await fetch(base + "/api/rooms")).json();
  room = rooms.find((r: any) => r.slug === "general").id;
  other = rooms.find((r: any) => r.slug === "study").id;
  const guest = await fetch(base + "/api/guest-sessions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "QA giao thức" }),
  });
  token = (await guest.json()).token;
});
afterAll(async () => {
  for (const ws of connections) ws.close();
  await db.end();
});
it("gửi trước join, lệch phòng và payload xung đột", async () => {
  const frame = {
    type: "message.send",
    roomId: room,
    clientMessageId: randomUUID(),
    body: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Tin giao thức" }],
        },
      ],
    },
  };
  const request = await connect();
  expect((await request(frame)).type).toBe("error");
  await request({ type: "room.join", roomId: other, requestId: "a" });
  expect((await request(frame)).type).toBe("error");
  await request({ type: "room.join", roomId: room, requestId: "b" });
  const ack = await request(frame);
  expect(ack.type).toBe("message.ack");
  expect((await request(frame)).message.messageId).toBe(ack.message.messageId);
  const changed = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "Nội dung khác" }] },
    ],
  };
  expect((await request({ ...frame, body: changed })).code).toBe("CONFLICT");
});
it("từ chối file và media pending, gửi ảnh và đối chiếu DB", async () => {
  const url = base + "/api/rooms/" + room + "/attachments";
  const headers = { Authorization: "Bearer " + token };
  const data = await sharp({
    create: { width: 32, height: 12, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  async function post(
    files: { bytes: Uint8Array; name: string; type: string }[],
  ) {
    const form = new FormData();
    for (const file of files)
      form.append(
        "file",
        new Blob([new Uint8Array(file.bytes)], { type: file.type }),
        file.name,
      );
    return fetch(url, { method: "POST", headers, body: form });
  }
  const file = { bytes: data, name: "qa.png", type: "image/png" };
  expect(
    (await post([{ ...file, bytes: new Uint8Array(5242881) }])).status,
  ).toBe(413);
  expect((await post([file, file])).ok).toBe(false);
  expect((await post([{ ...file, name: "qa.jpg" }])).status).toBe(400);
  const item = await (await post([file])).json();
  const path = item.variants[0].url;
  expect((await fetch(base + path)).status).toBe(404);
  const request = await connect();
  await request({ type: "room.join", roomId: room, requestId: "c" });
  const result = await request({
    type: "message.send",
    roomId: room,
    clientMessageId: randomUUID(),
    body: null,
    attachmentId: item.attachmentId,
  });
  expect(result.type).toBe("message.ack");
  const media = await fetch(base + path);
  expect(media.headers.get("content-type")).toContain("image/webp");
  const content = Buffer.from(await media.arrayBuffer());
  const row = (
    await db.query(
      `SELECT m.id,v.object_key,v.byte_size FROM messages m
 JOIN attachment_variants v ON v.attachment_id=m.attachment_id WHERE m.id=$1`,
      [result.message.messageId],
    )
  ).rows[0];
  expect(Number(row.byte_size)).toBe(content.length);
  console.log(
    "Bằng chứng",
    JSON.stringify({
      messageId: row.id,
      roomSeq: result.message.roomSeq,
      attachmentId: item.attachmentId,
      objectKey: row.object_key,
      bytes: content.length,
    }),
  );
});
