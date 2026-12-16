import { randomUUID } from "node:crypto";
import { Router } from "express";
import multer from "multer";
import sharp from "sharp";
import { z } from "zod";
import { memberState, requireUser } from "./auth.js";
import { HttpError, parse } from "../utils/http.js";
import { PhotoFile } from "../../database/models.js";

// Parse image uploads independently of JSON requests.
const image = multer({
  // Limit compressed upload size before inspecting the decoded image.
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 2 },
});
const kindSchema = z.enum(["avatar", "progress", "meal"]);

// Avoid requesting a square larger than the source can provide.
export function squareSize(metadata, limit) {
  // Cap the square crop at the shorter oriented edge.
  return Math.min(
    limit,
    metadata.autoOrient?.width || metadata.width,
    metadata.autoOrient?.height || metadata.height,
  );
}

// Ownership and intended use both matter when attaching an existing upload.
export async function assertPhoto(owner, id, kind) {
  // A reference must match the owner, intended use and stored bytes.
  if (
    id &&
    !(await PhotoFile.exists({ owner, id, kind, content: { $ne: null } }))
  )
    throw new HttpError(
      422,
      "Choose a private photo uploaded for this feature.",
    );
}

// Several journal fields can keep the same stored photo in use.
export function referencesPhoto(state, id) {
  return (
    state.profile?.avatar === id ||
    state.logs.some((row) => row.photo === id) ||
    state.progress.some((row) => row.photo === id)
  );
}

// Keep file cleanup reusable across journal operations.
export async function removePhotoFile(photo) {
  // Include ownership in the deletion filter even after resolving the file.
  await PhotoFile.deleteOne({ owner: photo.owner, id: photo.id });
}

export const photosRouter = Router();
// Check identity before reading any private image.
photosRouter.use(requireUser);
photosRouter.post("/", image.single("photo"), async (req, res) => {
  if (req.user.demo)
    throw new HttpError(403, "Use your own account to upload private photos.");
  // Use the upload purpose to select processing rules.
  const kind = parse(kindSchema, req.body.kind);
  const crop = req.body.crop === "true";
  // Reject empty uploads before decoding any bytes.
  if (!req.file) throw new HttpError(400, "Choose a JPEG, PNG or WebP photo.");
  if ((await PhotoFile.countDocuments({ owner: req.user._id })) >= 200)
    throw new HttpError(422, "Remove an unused photo before adding another.");
  let output;
  try {
    // Limit decoded pixels because a small upload can expand in memory.
    const pipeline = sharp(req.file.buffer, {
      // A small compressed file can still expand into millions of pixels.
      limitInputPixels: 32_000_000,
      failOn: "warning",
    });
    const meta = await pipeline.metadata();
    // Check decoded format and frame count independently of the filename.
    if (!["jpeg", "png", "webp"].includes(meta.format) || (meta.pages || 1) > 1)
      throw new Error("Unsupported photo");
    // Avatars always use a square crop.
    const square = crop || kind === "avatar";
    const limit = kind === "avatar" ? 480 : 1440;
    const size = square ? squareSize(meta, limit) : limit;
    // Apply camera orientation before resizing or cropping.
    output = await pipeline
      .autoOrient()
      .resize({
        width: size,
        height: size,
        // Avoid upscaling photos smaller than the output limit.
        withoutEnlargement: true,
        // Cover fills the square while inside keeps the whole photo.
        fit: square ? "cover" : "inside",
      })
      .webp({ quality: 83 })
      // Return dimensions alongside the encoded bytes.
      .toBuffer({ resolveWithObject: true });
  // Map decoder failures to a single user-facing validation error.
  } catch {
    throw new HttpError(
      422,
      "Use a readable JPEG, PNG or WebP photo under 32 megapixels.",
    );
  }
  const id = randomUUID();
  // Persist metadata and processed bytes together.
  await PhotoFile.create({
    owner: req.user._id,
    id,
    kind,
    // Measure storage using the converted image size.
    bytes: output.data.length,
    width: output.info.width,
    // Use output dimensions because rotation can swap the axes.
    height: output.info.height,
    content: output.data,
  });
  return res.status(201).json({ id });
});

// Look up the image using the current member's scope.
photosRouter.get("/:id", async (req, res) => {
  const photo = await PhotoFile.findOne({
    // Scope the lookup to the signed-in owner.
    owner: req.user._id,
    id: req.params.id,
  }).select("+content");
  if (!photo?.content?.length)
    throw new HttpError(404, "This photo is unavailable.");
  res
    .set("Cache-Control", "private, no-store")
    .type("webp")
    .send(Buffer.from(photo.content));
});

// Check references before allowing a direct removal.
photosRouter.delete("/:id", async (req, res) => {
  const photo = await PhotoFile.findOne({
    // Apply the same ownership check before deletion.
    owner: req.user._id,
    id: req.params.id,
  });
  if (!photo) return res.sendStatus(204);
  // Keep files still referenced by a saved record.
  if (referencesPhoto(await memberState(req.user), photo.id))
    throw new HttpError(409, "Remove this photo from its record first.");
  await removePhotoFile(photo);
  return res.sendStatus(204);
});
