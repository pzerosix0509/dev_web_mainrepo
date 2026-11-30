import { SignJWT, jwtVerify } from "jose";
import { randomUUID } from "node:crypto";
import { env, Problem } from "./config";
import { z } from "zod";
const key = new TextEncoder().encode(env.SESSION_SECRET);
if (key.length < 32)
  throw Error("Cần đặt SESSION_SECRET ít nhất 32 byte trong .env");
export async function issue(name: string) {
  const id = randomUUID();
  const token = await new SignJWT({ name })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(id)
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(key);
  return { id, name, token };
}
export async function verify(token: string) {
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    return {
      id: z.uuid().parse(payload.sub),
      name: z.string().parse(payload.name),
      expires: Number(payload.exp) * 1000,
    };
  } catch {
    throw new Problem(401, "SESSION", "Phiên đã hết hạn. Vui lòng vào lại.");
  }
}
