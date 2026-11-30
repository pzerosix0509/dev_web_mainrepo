import Fastify from "fastify";
import multipart from "@fastify/multipart";
import sockets from "@fastify/websocket";
import rateLimit from "@fastify/rate-limit";
import staticFiles from "@fastify/static";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { existsSync } from "node:fs";
import { z, ZodError } from "zod";
import { db, bad, env, Problem, root, fault } from "./config";
import { history, save } from "./messages";
import { upload, discard, sweep, s3, bucket } from "./media";
import { issue, verify } from "./session";
import type { WebSocket } from "ws";
import type { Readable } from "node:stream";

const app = Fastify({ bodyLimit: 6 * 1024 * 1024, requestTimeout: 30000 });
const allowed = new Set(
  (env.ORIGINS || "http://localhost:5174,http://localhost:3002").split(","),
);
app.addHook("onRequest", async (req) => {
  if (req.headers.origin && !allowed.has(req.headers.origin))
    throw new Problem(403, "ORIGIN", "Origin không hợp lệ");
});
await app.register(rateLimit, { max: 300, timeWindow: 60000 });
await app.register(multipart, {
  limits: { files: 1, fields: 0, parts: 2, fileSize: 5242881 },
});
await app.register(sockets, { options: { maxPayload: 32768 } });
function explain(e: any) {
  if (e instanceof ZodError)
    return new Problem(400, "INVALID", "Dữ liệu sai cấu trúc");
  if (e instanceof Problem) return e;
  if (e.statusCode && e.statusCode < 500)
    return new Problem(e.statusCode, e.code || "REQUEST", e.message);
  console.error("Lỗi dịch vụ", e.code || e.name);
  return new Problem(503, "SERVICE", "Dịch vụ tạm thời gián đoạn");
}
app.setErrorHandler((e, _req, reply) => {
  const err = explain(e);
  reply.code(err.statusCode).send({ code: err.code, message: err.message });
});
const roomParam = z.object({ roomId: z.uuid() });
async function roomExists(id: string) {
  const result = await db.query("SELECT last_seq FROM rooms WHERE id=$1", [id]);
  if (!result.rowCount) throw new Problem(404, "ROOM", "Không tìm thấy phòng");
  return result.rows[0].last_seq as string;
}
const bearer = (value?: string) => verify(value?.replace(/^Bearer /, "") || "");
app.get(
  "/api/rooms",
  async () =>
    (
      await db.query(
        "SELECT id,slug,name FROM rooms WHERE slug IN ('general','study') ORDER BY slug",
      )
    ).rows,
);
app.post("/api/guest-sessions", async (req) =>
  issue(
    z.object({ name: z.string().trim().min(1).max(50) }).parse(req.body).name,
  ),
);
const seq = z
  .string()
  .regex(/^\d{1,19}$/)
  .refine((v) => BigInt(v) <= 9223372036854775807n)
  .optional();
app.get("/api/rooms/:roomId/messages", async (req) => {
  const { roomId } = roomParam.parse(req.params);
  const cursor = z
    .object({
      beforeSeq: seq,
      afterSeq: seq,
      untilSeq: seq,
      limit: z.coerce.number().int().min(1).max(100).default(30),
    })
    .parse(req.query);
  if (cursor.beforeSeq && cursor.afterSeq)
    throw bad("Chọn một chiều phân trang");
  await roomExists(roomId);
  return history(roomId, cursor);
});
let active = 0;
app.post("/api/rooms/:roomId/attachments", async (req) => {
  const guest = await bearer(req.headers.authorization);
  const { roomId } = roomParam.parse(req.params);
  await roomExists(roomId);
  if (active >= 3)
    throw new Problem(429, "BUSY", "Máy chủ đang xử lý ảnh khác");
  active++;
  try {
    let file: { data: Buffer; name: string; mime: string } | undefined;
    for await (const part of req.parts()) {
      if (file || part.type !== "file" || part.fieldname !== "file")
        throw bad("Chỉ nhận một trường file");
      const data = await part.toBuffer();
      if (part.file.truncated || data.length > 5242880)
        throw new Problem(413, "SIZE", "Ảnh vượt 5 MiB");
      file = { data, name: part.filename, mime: part.mimetype };
    }
    if (!file) throw bad("Thiếu ảnh");
    return await upload(roomId, guest.id, file.data, file.name, file.mime);
  } finally {
    active--;
  }
});
app.delete("/api/attachments/:id", async (req, reply) => {
  const { id } = z.object({ id: z.uuid() }).parse(req.params);
  const guest = await bearer(req.headers.authorization);
  await discard(id, guest.id);
  return reply.code(204).send();
});
app.get("/media/attachments/:id/:kind", async (req, reply) => {
  reply.header("Cache-Control", "no-store");
  const { id, kind } = z
    .object({ id: z.uuid(), kind: z.string() })
    .parse(req.params);
  const row = (
    await db.query(
      "SELECT object_key FROM attachment_variants JOIN attachments ON attachments.id=attachment_id WHERE attachment_id=$1 AND kind=$2 AND status='attached'",
      [id, kind],
    )
  ).rows[0];
  if (!row) throw new Problem(404, "MEDIA", "Không tìm thấy ảnh");
  const obj = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: row.object_key }),
  );
  if (obj.ETag) reply.header("ETag", obj.ETag);
  reply
    .header("Cache-Control", "private,max-age=31536000,immutable")
    .header("X-Content-Type-Options", "nosniff")
    .type("image/webp");
  return reply.send(obj.Body as Readable);
});

const peers = new Map<WebSocket, string>();
app.get("/ws", { websocket: true }, (ws, req) => {
  if (!allowed.has(req.headers.origin || "")) {
    ws.close(1008);
    return;
  }
  let guest: Awaited<ReturnType<typeof verify>> | undefined;
  let chain = Promise.resolve();
  let queued = 0;
  let count = 0;
  let period = Date.now();
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const authDeadline = setTimeout(() => {
    if (!guest) ws.close(1008);
  }, 10000);
  const send = (event: object) => {
    if (ws.readyState === 1) ws.send(JSON.stringify(event));
  };
  ws.on("close", () => {
    clearTimeout(authDeadline);
    clearTimeout(expiry);
    peers.delete(ws);
  });
  ws.on("message", (data) => {
    if (Date.now() - period >= 60000) {
      count = 0;
      period = Date.now();
    }
    if (++count > 180 || ++queued > 32) {
      ws.close(1008);
      return;
    }
    chain = chain
      .then(async () => {
        if (ws.readyState !== 1) return;
        let f: Record<string, unknown> = {};
        try {
          try {
            f = z
              .record(z.string(), z.unknown())
              .parse(JSON.parse(data.toString()));
          } catch {
            throw bad("Frame sai JSON");
          }
          if (f.type === "auth" && !guest) {
            guest = await verify(z.string().parse(f.token));
            expiry = setTimeout(
              () => ws.close(1008),
              Math.max(1, guest.expires - Date.now()),
            );
            send({ type: "auth.ok" });
            return;
          }
          if (!guest || Date.now() >= guest.expires)
            throw new Problem(401, "SESSION", "Phiên không hợp lệ");
          const roomId = z.uuid().parse(f.roomId);
          if (f.type === "room.join") {
            peers.delete(ws);
            await roomExists(roomId);
            if (ws.readyState !== 1) return;
            peers.set(ws, roomId);
            const highWaterSeq = await roomExists(roomId);
            send({
              type: "room.joined",
              roomId,
              requestId: f.requestId,
              highWaterSeq,
            });
            return;
          }
          if (f.type !== "message.send" || peers.get(ws) !== roomId)
            throw bad("Cần tham gia đúng phòng");
          const id = z.uuid().parse(f.clientMessageId);
          const attachment = z.uuid().nullish().parse(f.attachmentId) ?? null;
          const result = await save(roomId, guest, id, f.body, attachment);
          if (result.fresh) {
            const event = JSON.stringify({
              type: "message.created",
              message: result.message,
            });
            for (const [other, room] of peers)
              if (other !== ws && room === roomId && other.readyState === 1)
                other.send(event);
          }
          if (fault("ack") && result.fresh) {
            ws.close(1012);
            return;
          }
          send({ type: "message.ack", message: result.message });
        } catch (e) {
          const err = explain(e);
          send({
            type: "error",
            requestId: f.requestId,
            roomId: f.roomId,
            clientMessageId: f.clientMessageId,
            code: err.code,
            message: err.message,
          });
          if (err.statusCode === 401) ws.close(1008);
        }
      })
      .finally(() => {
        queued--;
      });
  });
});
if (existsSync(root("client/dist/index.html"))) {
  await app.register(staticFiles, { root: root("client/dist") });
  app.setNotFoundHandler((req, reply) =>
    req.method === "GET" && req.headers.accept?.includes("text/html")
      ? reply.sendFile("index.html")
      : reply.code(404).send({ code: "NOT_FOUND", message: "Không tìm thấy" }),
  );
}
let cleaning = false;
async function cleanup() {
  if (cleaning) return;
  cleaning = true;
  try {
    await sweep();
  } catch {
    console.warn("Chưa kết nối được DB để dọn ảnh");
  } finally {
    cleaning = false;
  }
}
void cleanup();
const timer = setInterval(cleanup, 15000);
timer.unref();
await app.listen({ host: "127.0.0.1", port: Number(env.PORT || 3002) });
console.log("Chat server", app.server.address());
