// Bộ kiểm thử restart riêng cho Windows khi không có Docker engine.
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { chromium } from "@playwright/test";
import {
  S3Client,
  HeadBucketCommand,
  CreateBucketCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3";
import { env, root } from "../server/config";
const pgBin = env.QA_PG_BIN;
const weed = env.QA_WEED_EXE;
if (!pgBin || !weed)
  throw Error("Đặt QA_PG_BIN và QA_WEED_EXE đến bản PostgreSQL/SeaweedFS test");
const folder = await mkdtemp(join(env.QA_WORK || tmpdir(), "w10-restart-"));
const pgData = join(folder, "pg");
const weedData = join(folder, "weed");
await mkdir(weedData);
const evidence = root("evidence");
await mkdir(evidence, { recursive: true });
const base = "http://localhost:3018";
const endpoint = "http://127.0.0.1:18335";
const database = "postgres://chat@127.0.0.1:15435/postgres";
const bucket = "w10-test";
const options = {
  ...env,
  DATABASE_URL: database,
  PORT: "3018",
  ORIGINS: base,
  S3_ENDPOINT: endpoint,
  S3_BUCKET: bucket,
  S3_ACCESS_KEY: "qa",
  S3_SECRET_KEY: "qa-local",
  NODE_ENV: "test",
};
const storage = new S3Client({
  region: "us-east-1",
  endpoint,
  forcePathStyle: true,
  credentials: { accessKeyId: "qa", secretAccessKey: "qa-local" },
  maxAttempts: 1,
});
await writeFile(
  join(folder, "s3.json"),
  JSON.stringify({
    identities: [
      {
        name: "qa",
        credentials: [{ accessKey: "qa", secretKey: "qa-local" }],
        actions: ["Admin", "Read", "Write", "List"],
      },
    ],
  }),
);
function launch(exe: string, args: string[], cwd = folder) {
  return spawn(exe, args, {
    cwd,
    env: options,
    stdio: "ignore",
    windowsHide: true,
  });
}
async function stop(p?: ChildProcess) {
  if (!p || p.exitCode !== null || p.signalCode) return;
  const ended = once(p, "exit");
  p.kill();
  await ended;
}
async function until(check: () => Promise<unknown>, child: ChildProcess) {
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null)
      throw Error("Service thoát: " + child.exitCode);
    try {
      if (await check()) return;
    } catch {
      /* Chờ service sẵn sàng. */
    }
    await delay(500);
  }
  throw Error("Hết thời gian đợi service");
}
async function sql(statement: string, args: unknown[] = []) {
  const c = new pg.Client({
    connectionString: database,
    connectionTimeoutMillis: 1000,
  });
  try {
    await c.connect();
    return (await c.query(statement, args)).rows;
  } finally {
    await c.end();
  }
}
let postgres: ChildProcess | undefined;
let seaweed: ChildProcess | undefined;
let backend: ChildProcess | undefined;
async function services() {
  postgres = launch(join(pgBin!, "postgres.exe"), [
    "-D",
    pgData,
    "-p",
    "15435",
    "-h",
    "127.0.0.1",
  ]);
  await until(() => sql("SELECT 1"), postgres);
  seaweed = launch(
    weed!,
    [
      "server",
      "-dir=.",
      "-master.dir=.",
      "-ip=127.0.0.1",
      "-ip.bind=127.0.0.1",
      "-master.port=19334",
      "-volume.port=18081",
      "-master.volumeSizeLimitMB=64",
      "-filer",
      "-filer.port=18889",
      "-s3",
      "-s3.port=18335",
      "-s3.config=" + join(folder, "s3.json"),
    ],
    weedData,
  );
  await until(async () => {
    try {
      await storage.send(new HeadBucketCommand({ Bucket: bucket }));
      return true;
    } catch (e) {
      return (e as any).$metadata?.httpStatusCode === 404;
    }
  }, seaweed);
}
async function startBackend() {
  backend = launch(
    process.execPath,
    ["--import", "tsx", "server/main.ts"],
    root(""),
  );
  await until(async () => (await fetch(base + "/api/rooms")).ok, backend);
}
async function stopServices() {
  await stop(backend);
  await stop(seaweed);
  if (postgres?.exitCode === null) {
    execFileSync(
      join(pgBin!, "pg_ctl.exe"),
      ["-D", pgData, "stop", "-m", "fast", "-w"],
      { windowsHide: true },
    );
  }
}
const browser = await chromium.launch();
const context = await browser.newContext({
  recordVideo: { dir: folder, size: { width: 1024, height: 768 } },
  viewport: { width: 1024, height: 768 },
});
const page = await context.newPage();
const video = page.video();
const records: object[] = [];
page.on("websocket", (ws) => {
  ws.on("framereceived", (data) => {
    const f = JSON.parse(String(data.payload));
    records.push({
      direction: "received",
      event: f.type,
      id: f.message?.messageId,
    });
  });
  ws.on("framesent", (data) => {
    const f = JSON.parse(String(data.payload));
    records.push({
      direction: "sent",
      event: f.type,
      clientMessageId: f.clientMessageId,
    });
  });
});
page.on("response", (r) => {
  if (r.url().includes("/api/") || r.url().includes("/media/"))
    records.push({ path: new URL(r.url()).pathname, status: r.status() });
});
async function snapshot(id: string) {
  const [row] = await sql(
    `SELECT m.id,m.room_seq,m.body_json,a.id AS attachment_id,v.object_key,v.byte_size
 FROM messages m JOIN attachments a ON a.id=m.attachment_id
 JOIN attachment_variants v ON v.attachment_id=a.id WHERE m.id=$1 ORDER BY width LIMIT 1`,
    [id],
  );
  const object = await storage.send(
    new GetObjectCommand({ Bucket: bucket, Key: row.object_key }),
  );
  const bytes = await object.Body!.transformToByteArray();
  return { ...row, sha256: createHash("sha256").update(bytes).digest("hex") };
}
try {
  execFileSync(
    join(pgBin, "initdb.exe"),
    [
      "-D",
      pgData,
      "--no-sync",
      "-U",
      "chat",
      "-A",
      "trust",
      "--locale=C",
      "-E",
      "UTF8",
    ],
    { windowsHide: true },
  );
  await services();
  execFileSync(process.execPath, ["--import", "tsx", "server/migrate.ts"], {
    cwd: root(""),
    env: options,
  });
  await storage.send(new CreateBucketCommand({ Bucket: bucket }));
  await startBackend();
  await page.goto(base);
  await page.getByLabel("Tên hiển thị").fill("An Nguyễn");
  await page.getByRole("button", { name: "Tham gia trò chuyện" }).click();
  await page.getByText("Đã kết nối", { exact: true }).waitFor();
  const text = "Kiểm tra lưu bền " + randomUUID().slice(0, 8);
  await page.getByRole("textbox", { name: "Nội dung tin nhắn" }).fill(text);
  await page
    .locator("input[type=file]")
    .setInputFiles(root("fixtures/small.png"));
  await page.getByText("Đã tải", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Gửi", exact: true }).click();
  await page.getByText("Đã gửi", { exact: true }).waitFor();
  const id = await page
    .locator("article[data-message]")
    .getAttribute("data-message");
  if (!id) throw Error("Thiếu messageId");
  const before = await snapshot(id);
  await stopServices();
  await services();
  await startBackend();
  await page.reload();
  const message = page.locator('[data-message="' + id + '"]');
  await message.getByText(text, { exact: true }).waitFor();
  await message.locator("img").evaluate(async (el: HTMLImageElement) => {
    await el.decode();
  });
  const after = await snapshot(id);
  if (JSON.stringify(before) !== JSON.stringify(after))
    throw Error("Dữ liệu sau restart thay đổi");
  await writeFile(
    join(evidence, "persistence.json"),
    JSON.stringify({ before, after, records }, null, 2),
  );
  console.log(
    "PASS: backend, PostgreSQL và SeaweedFS đã restart; messageId, JSON, object key, byte size và SHA-256 khớp.",
  );
} finally {
  await context.close();
  if (video) await video.saveAs(join(evidence, "restart.webm"));
  await browser.close();
  await stopServices();
  storage.destroy();
}
