import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import pg from "pg";
export const root = (path: string) =>
  fileURLToPath(new URL("../" + path, import.meta.url));
dotenv.config({ path: root(".env"), quiet: true });
export const env = process.env;
export const db = new pg.Pool({
  connectionString: env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
db.on("error", (error) => {
  console.warn("Kết nối PostgreSQL nhàn rỗi đã đóng", error.name);
});
export class Problem extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const bad = (message: string) => new Problem(400, "INVALID", message);
export async function transaction<T>(work: (c: pg.PoolClient) => Promise<T>) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const value = await work(c);
    await c.query("COMMIT");
    return value;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export function fault(kind: string) {
  return env.NODE_ENV === "test" && env.TEST_FAULT === kind;
}
