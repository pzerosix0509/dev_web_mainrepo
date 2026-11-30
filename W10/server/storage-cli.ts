import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { s3, bucket } from "./media";
import { randomUUID } from "node:crypto";
if (process.argv.includes("--bootstrap")) {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch (e) {
    if ((e as any).$metadata?.httpStatusCode !== 404) throw e;
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}
const params = { Bucket: bucket, Key: "verify/" + randomUUID() };
try {
  await s3.send(new PutObjectCommand({ ...params, Body: "w10" }));
  const meta = await s3.send(new HeadObjectCommand(params));
  const obj = await s3.send(new GetObjectCommand(params));
  if (
    meta.ContentLength !== 3 ||
    (await obj.Body?.transformToString()) !== "w10"
  )
    throw Error("Sai dữ liệu");
} finally {
  await s3.send(new DeleteObjectCommand(params));
}
console.log("Put/Head/Get/Delete OK");
