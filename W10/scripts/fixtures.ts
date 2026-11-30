import sharp from "sharp";
import { mkdir, writeFile } from "node:fs/promises";
import { root } from "../server/config";
const directory = root("fixtures");
await mkdir(directory, { recursive: true });
const save = (name: string, data: Buffer | string) =>
  writeFile(directory + "/" + name, data);
const image = (w: number, h: number) =>
  sharp({
    create: { width: w, height: h, channels: 4, background: "#5577cc88" },
  });
await save("small.png", await image(120, 80).png().toBuffer());
await save("portrait.png", await image(1000, 2000).png().toBuffer());
await save("landscape.webp", await image(2000, 1000).webp().toBuffer());
await save("too-wide.png", await image(6001, 2).png().toBuffer());
await save("too-many-pixels.png", await image(4500, 4500).png().toBuffer());
await save("fake.jpg", "Ảnh giả dùng cho kiểm thử.");
const jpeg = await image(400, 260)
  .jpeg()
  .withMetadata({ orientation: 6 })
  .withExif({
    IFD3: {
      GPSLatitudeRef: "N",
      GPSLatitude: "10/1 0/1 0/1",
      GPSLongitudeRef: "E",
      GPSLongitude: "106/1 0/1 0/1",
    },
  })
  .toBuffer();
await save("orientation-gps.jpg", jpeg);
await save("truncated.jpg", jpeg.subarray(0, jpeg.length - 40));
// Các đoạn comment JPEG là dữ liệu hợp lệ và không thay đổi pixel.
function paddedJpeg(size: number) {
  const chunks = [jpeg.subarray(0, 2)];
  let remaining = size - jpeg.length;
  while (remaining) {
    let length = Math.min(65535, remaining);
    if (remaining > length && remaining - length < 4) length -= 4;
    const comment = Buffer.alloc(length, 32);
    comment.writeUInt16BE(0xfffe, 0);
    comment.writeUInt16BE(length - 2, 2);
    chunks.push(comment);
    remaining -= length;
  }
  return Buffer.concat([...chunks, jpeg.subarray(2)]);
}
await save("exact-5MiB.jpg", paddedJpeg(5242880));
await save("over-5MiB.jpg", paddedJpeg(5242881));
console.log("Đã tạo fixtures trong", directory);
