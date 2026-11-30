import { beforeAll, afterAll, afterEach, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { db, env } from "../server/config";
import { save, history } from "../server/messages";
import { variants, upload, discard, sweep, s3, bucket } from "../server/media";
import { HeadObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
const room = randomUUID();
const owner = { id: randomUUID(), name: "QA" };
const body = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Xin chào" }] },
  ],
};
let data: Buffer;
beforeAll(async () => {
  if (
    env.NODE_ENV !== "test" ||
    !env.DATABASE_URL?.includes("w10_test") ||
    !bucket.includes("test")
  )
    throw Error("Cần DB w10_test và bucket test độc lập");
  await db.query(
    "INSERT INTO rooms(id,slug,name) VALUES($1::uuid,$1::uuid::text,$2)",
    [room, "QA"],
  );
  data = await sharp({
    create: { width: 1200, height: 600, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
});
afterEach(() => {
  delete env.TEST_FAULT;
  delete env.TEST_TTL_SECONDS;
});
afterAll(async () => {
  await db.end();
});
it("commit theo phòng, retry đồng thời, xung đột và lịch sử", async () => {
  const id = randomUUID();
  const results = await Promise.all([
    save(room, owner, id, body, null),
    save(room, owner, id, body, null),
  ]);
  expect(results.filter((r) => r.fresh)).toHaveLength(1);
  expect(results[0].message.messageId).toBe(results[1].message.messageId);
  await expect(
    save(
      room,
      owner,
      id,
      {
        ...body,
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Đã thay đổi" }],
          },
        ],
      },
      null,
    ),
  ).rejects.toThrow();
  expect((await history(room, { limit: 30 })).messages).toHaveLength(1);
});
it("rollback giữ ảnh pending, retry ảnh đã attach, kiểm tra object", async () => {
  const item = await upload(room, owner.id, data, "a.png", "image/png");
  const id = randomUUID();
  env.TEST_FAULT = "db";
  await expect(
    save(room, owner, id, null, item.attachmentId),
  ).rejects.toThrow();
  expect(
    (
      await db.query("SELECT status FROM attachments WHERE id=$1", [
        item.attachmentId,
      ])
    ).rows[0].status,
  ).toBe("pending");
  delete env.TEST_FAULT;
  await save(room, owner, id, null, item.attachmentId);
  expect((await save(room, owner, id, null, item.attachmentId)).fresh).toBe(
    false,
  );
  await expect(discard(item.attachmentId, owner.id)).rejects.toThrow();
  for (const v of item.variants) {
    const meta = await s3.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: "chat/" + item.attachmentId + "/" + v.kind + ".webp",
      }),
    );
    expect(meta.ContentType).toBe("image/webp");
  }
});
it("xóa sai phiên, lỗi xóa, retry cleanup và TTL", async () => {
  const item = await upload(room, owner.id, data, "a.png", "image/png");
  await expect(discard(item.attachmentId, randomUUID())).rejects.toThrow();
  env.TEST_FAULT = "delete";
  await expect(discard(item.attachmentId, owner.id)).rejects.toThrow();
  delete env.TEST_FAULT;
  await sweep();
  expect(
    (
      await db.query("SELECT id FROM attachments WHERE id=$1", [
        item.attachmentId,
      ])
    ).rowCount,
  ).toBe(0);
  env.TEST_TTL_SECONDS = "0";
  const expired = await upload(room, owner.id, data, "b.png", "image/png");
  await sweep();
  expect(
    (
      await db.query("SELECT id FROM attachments WHERE id=$1", [
        expired.attachmentId,
      ])
    ).rowCount,
  ).toBe(0);
});
it("thu hồi upload dở khi Put lỗi", async () => {
  expect((await variants(data, "x.png", "image/png")).length).toBeGreaterThan(
    1,
  );
  env.TEST_FAULT = "put";
  await expect(
    upload(room, owner.id, data, "x.png", "image/png"),
  ).rejects.toThrow();
  expect(
    (
      await db.query(
        "SELECT id FROM attachments WHERE room_id=$1 AND status IN ('uploading','deleting')",
        [room],
      )
    ).rowCount,
  ).toBe(0);
});

it("gửi và bỏ ảnh đồng thời chỉ có một đường thắng", async () => {
  const item = await upload(room, owner.id, data, "race.png", "image/png");
  const paths = await Promise.allSettled([
    save(room, owner, randomUUID(), null, item.attachmentId),
    discard(item.attachmentId, owner.id),
  ]);
  expect(paths.filter((result) => result.status === "fulfilled")).toHaveLength(
    1,
  );
  const records = await db.query("SELECT status FROM attachments WHERE id=$1", [
    item.attachmentId,
  ]);
  const objects = await s3.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: "chat/" + item.attachmentId + "/",
    }),
  );
  if (paths[0].status === "fulfilled") {
    expect(records.rows[0].status).toBe("attached");
    expect(objects.KeyCount).toBe(item.variants.length);
  } else {
    expect(records.rowCount).toBe(0);
    expect(objects.KeyCount).toBe(0);
  }
});
it("dọn object còn lại sau upload hết lease", async () => {
  const item = await upload(room, owner.id, data, "orphan.png", "image/png");
  await db.query(
    "UPDATE attachments SET status='uploading', expires_at=now()-interval '1 second' WHERE id=$1",
    [item.attachmentId],
  );
  await sweep();
  const objects = await s3.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: "chat/" + item.attachmentId + "/",
    }),
  );
  expect(objects.KeyCount).toBe(0);
  expect(
    (
      await db.query("SELECT id FROM attachments WHERE id=$1", [
        item.attachmentId,
      ])
    ).rowCount,
  ).toBe(0);
});
