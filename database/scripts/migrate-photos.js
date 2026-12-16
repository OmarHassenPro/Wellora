import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import mongoose from "mongoose";
import { connectDatabase } from "../../backend/config.js";
import { PhotoFile } from "../models.js";

const source = resolve(
  process.argv[2] || process.env.UPLOAD_DIR || ".wellora/uploads",
);
const missingContent = { content: null };
const failures = [];
let copied = 0;
try {
  await connectDatabase();
  for await (const photo of PhotoFile.find(missingContent).lean().cursor()) {
    try {
      // Validate the ID before using it as a local filename.
      if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(photo.id))
        throw new Error("Invalid photo ID.");
      const content = await readFile(resolve(source, `${photo.id}.webp`));
      if (
        content.length !== photo.bytes ||
        content.toString("ascii", 0, 4) !== "RIFF" ||
        content.toString("ascii", 8, 12) !== "WEBP"
      )
        throw new Error("File differs from the saved WebP metadata.");
      // Recheck for missing content in case another migration ran first.
      const result = await PhotoFile.updateOne(
        { _id: photo._id, ...missingContent },
        { $set: { content } },
        { timestamps: false },
      );
      copied += result.modifiedCount;
    } catch (error) {
      failures.push({ id: photo.id, reason: error.code || error.message });
    }
  }
  const remaining = await PhotoFile.countDocuments(missingContent);
  console.log(JSON.stringify({ copied, remaining, failures }));
  if (remaining) process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
