import { db, root } from "./config";
import { readFile } from "node:fs/promises";
try {
  for (const name of ["001", "seed"])
    await db.query(await readFile(root("sql/" + name + ".sql"), "utf8"));
  console.log("Migration và seed hoàn tất");
} finally {
  await db.end();
}
