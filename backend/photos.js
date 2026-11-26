import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { z } from "zod";
import { memberState, requireUser } from "./auth.js";
import { config } from "./config.js";
import { HttpError, parse } from "./http.js";
import { PhotoFile } from "../database/models.js";

const image = multer({
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 2 },
});
const diskPath = (id) => resolve(config.uploadDir, `${id}.webp`);
const kindSchema = z.enum(["avatar", "progress", "meal"]);

export function squareSize(metadata, limit) {
  return Math.min(
    limit,
    metadata.autoOrient?.width || metadata.width,
    metadata.autoOrient?.height || metadata.height,
  );
}

export async function assertPhoto(owner, id, kind) {
  if (id && !(await PhotoFile.exists({ owner, id, kind })))
    throw new HttpError(
      422,
      "Choose a private photo uploaded for this feature.",
    );
}

export function referencesPhoto(state, id) {
  return (
    state.profile?.avatar === id ||
    state.logs.some((row) => row.photo === id) ||
    state.progress.some((row) => row.photo === id)
  );
}

export async function removePhotoFile(photo) {
  try {
    await unlink(diskPath(photo.id));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await PhotoFile.deleteOne({ owner: photo.owner, id: photo.id });
}

export const photosRouter = Router();
photosRouter.use(requireUser);
photosRouter.post("/", image.single("photo"), async (req, res) => {
  if (req.user.demo)
    throw new HttpError(403, "Use your own account to upload private photos.");
  const kind = parse(kindSchema, req.body.kind);
  const crop = req.body.crop === "true";
  if (!req.file) throw new HttpError(400, "Choose a JPEG, PNG or WebP photo.");
  if ((await PhotoFile.countDocuments({ owner: req.user._id })) >= 200)
    throw new HttpError(422, "Remove an unused photo before adding another.");
  let output;
  try {
    const pipeline = sharp(req.file.buffer, {
      limitInputPixels: 32_000_000,
      failOn: "warning",
    });
    const meta = await pipeline.metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format) || (meta.pages || 1) > 1)
      throw new Error("Unsupported photo");
    const square = crop || kind === "avatar";
    const limit = kind === "avatar" ? 480 : 1440;
    const size = square ? squareSize(meta, limit) : limit;
    output = await pipeline
      .autoOrient()
      .resize({
        width: size,
        height: size,
        withoutEnlargement: true,
        fit: square ? "cover" : "inside",
      })
      .webp({ quality: 83 })
      .toBuffer({ resolveWithObject: true });
  } catch {
    throw new HttpError(
      422,
      "Use a readable JPEG, PNG or WebP photo under 32 megapixels.",
    );
  }
  const id = randomUUID();
  const storedInMongo = kind === "avatar";
  if (!storedInMongo) {
    await mkdir(config.uploadDir, { recursive: true });
    await writeFile(diskPath(id), output.data, { flag: "wx", mode: 0o600 });
  }
  try {
    await PhotoFile.create({
      owner: req.user._id,
      id,
      kind,
      bytes: output.data.length,
      width: output.info.width,
      height: output.info.height,
      ...(storedInMongo ? { content: output.data } : {}),
    });
  } catch (error) {
    if (!storedInMongo) await unlink(diskPath(id));
    throw error;
  }
  return res.status(201).json({ id });
});

photosRouter.get("/:id", async (req, res) => {
  const photo = await PhotoFile.findOne({
    owner: req.user._id,
    id: req.params.id,
  }).select("+content");
  if (!photo) throw new HttpError(404, "This photo is unavailable.");
  if (photo.content) return res.type("webp").send(Buffer.from(photo.content));
  res.type("webp").sendFile(diskPath(photo.id), (error) => {
    if (error && !res.headersSent)
      res.status(404).json({ error: "This photo is unavailable." });
  });
});

photosRouter.delete("/:id", async (req, res) => {
  const photo = await PhotoFile.findOne({
    owner: req.user._id,
    id: req.params.id,
  });
  if (!photo) return res.sendStatus(204);
  if (referencesPhoto(await memberState(req.user), photo.id))
    throw new HttpError(409, "Remove this photo from its record first.");
  await removePhotoFile(photo);
  return res.sendStatus(204);
});
