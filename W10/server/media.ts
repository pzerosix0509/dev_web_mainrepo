import sharp from "sharp";
import { fileTypeFromBuffer } from "file-type";
import { randomUUID } from "node:crypto";
import { extname } from "node:path";
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { bad, db, env, Problem, transaction, fault } from "./config";
export const bucket = env.S3_BUCKET || "chat-attachments";
export const s3 = new S3Client({
  region: "us-east-1",
  endpoint: env.S3_ENDPOINT,
  forcePathStyle: true,
  credentials: {
    accessKeyId: env.S3_ACCESS_KEY || "",
    secretAccessKey: env.S3_SECRET_KEY || "",
  },
  maxAttempts: 2,
  requestHandler: { connectionTimeout: 3000, requestTimeout: 15000 },
});
sharp.cache(false);
sharp.concurrency(2);
export async function variants(data: Buffer, filename: string, mime: string) {
  const ft = await fileTypeFromBuffer(data);
  const ext = extname(filename).toLowerCase().replace(".jpeg", ".jpg");
  if (
    !ft ||
    !["jpg", "webp", "png"].includes(ft.ext) ||
    ext !== "." + ft.ext ||
    mime !== ft.mime
  )
    throw bad("Định dạng ảnh không khớp");
  try {
    const src = sharp(data, { failOn: "warning", limitInputPixels: 20000000 });
    const meta = await src.metadata();
    if (
      Math.max(meta.width, meta.height) > 6000 ||
      (meta.pages ?? 1) !== 1 ||
      (ft.ext === "png" && animatedPng(data))
    )
      throw bad("Ảnh vượt kích thước hoặc có nhiều khung");
    const longest = Math.max(meta.width, meta.height);
    const result = [];
    for (const edge of new Set(
      [480, 960, 1600].map((n) => Math.min(n, longest)),
    )) {
      const { data: encoded, info } = await src
        .clone()
        .rotate()
        .resize(edge, edge, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 })
        .timeout({ seconds: 8 })
        .toBuffer({ resolveWithObject: true });
      result.push({
        kind: "w" + edge,
        width: info.width,
        height: info.height,
        data: encoded,
      });
    }
    return result;
  } catch {
    throw bad("Ảnh hỏng, quá lớn hoặc có nhiều khung");
  }
}
function animatedPng(b: Buffer) {
  for (let p = 8; p + 12 <= b.length; p += 12 + b.readUInt32BE(p)) {
    if (b.toString("ascii", p + 4, p + 8) === "acTL") return true;
  }
  return false;
}
const key = (id: string, kind: string) => "chat/" + id + "/" + kind + ".webp";
export async function upload(
  room: string,
  owner: string,
  data: Buffer,
  name: string,
  mime: string,
) {
  const parts = await variants(data, name, mime),
    id = randomUUID();
  await transaction(async (c) => {
    await c.query(
      "INSERT INTO attachments(id,room_id,upload_session_id,status,expires_at) VALUES($1,$2,$3,'uploading',now()+interval '2 minutes')",
      [id, room, owner],
    );
    for (const v of parts)
      await c.query(
        "INSERT INTO attachment_variants VALUES($1,$2,$3,'image/webp',$4,$5,$6)",
        [id, v.kind, key(id, v.kind), v.width, v.height, v.data.length],
      );
  });
  try {
    return await transaction(async (c) => {
      const row = await c.query(
        "SELECT id FROM attachments WHERE id=$1 AND status='uploading' FOR UPDATE",
        [id],
      );
      if (!row.rowCount) throw bad("Upload hết hạn");
      for (const v of parts) {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key(id, v.kind),
            Body: v.data,
            ContentType: "image/webp",
          }),
        );
        if (fault("put")) throw Error("test put");
      }
      const ttl =
        env.NODE_ENV === "test" ? Number(env.TEST_TTL_SECONDS || 1800) : 1800;
      const pending = await c.query(
        "UPDATE attachments SET status='pending',expires_at=now()+$2*interval '1 second' WHERE id=$1 RETURNING expires_at",
        [id, ttl],
      );
      return {
        attachmentId: id,
        expiresAt: pending.rows[0].expires_at,
        variants: parts.map(({ kind, width, height }) => ({
          kind,
          width,
          height,
          mimeType: "image/webp",
          url: "/media/attachments/" + id + "/" + kind,
        })),
      };
    });
  } catch (e) {
    await db.query(
      "UPDATE attachments SET status='deleting' WHERE id=$1 AND status='uploading'",
      [id],
    );
    await sweep();
    throw e;
  }
}
export async function discard(id: string, owner: string) {
  const r = await db.query(
    "UPDATE attachments SET status='deleting' WHERE id=$1 AND upload_session_id=$2 AND status='pending'",
    [id, owner],
  );
  if (!r.rowCount) throw new Problem(409, "STATE", "Ảnh không thể bỏ");
  await purge(id);
}
async function purge(id: string) {
  await transaction(async (c) => {
    const r = await c.query(
      "SELECT id FROM attachments WHERE id=$1 AND status='deleting' FOR UPDATE",
      [id],
    );
    if (!r.rowCount) return;
    const keys = (
      await c.query(
        "SELECT object_key FROM attachment_variants WHERE attachment_id=$1",
        [id],
      )
    ).rows;
    for (const { object_key } of keys) {
      if (fault("delete")) throw Error("test delete");
      await s3.send(
        new DeleteObjectCommand({ Bucket: bucket, Key: object_key }),
      );
    }
    await c.query("DELETE FROM attachments WHERE id=$1", [id]);
  });
}
export async function sweep() {
  await db.query(
    "UPDATE attachments SET status='deleting' WHERE id IN (SELECT id FROM attachments WHERE status IN ('uploading','pending') AND expires_at<=now() LIMIT 50 FOR UPDATE SKIP LOCKED)",
  );
  for (const { id } of (
    await db.query(
      "SELECT id FROM attachments WHERE status='deleting' ORDER BY expires_at LIMIT 50",
    )
  ).rows) {
    try {
      await purge(id);
    } catch {
      console.warn("Cleanup sẽ thử lại", id);
    }
  }
}
