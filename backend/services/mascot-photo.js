import { fileURLToPath } from "node:url";
import sharp from "sharp";

const expressions = [
  "coach-panda",
  "panda-thinking",
  "panda-worried",
  "panda-sad",
];
const backgrounds = ["#ffffff", "#192128"];
let references;

function thumbnail(image, background) {
  // Normalize size and orientation before comparing pixels.
  return image
    .autoOrient()
    .trim({ threshold: 27 })
    .resize(40, 40, { fit: "fill" })
    .flatten({ background })
    .toColourspace("srgb")
    .removeAlpha()
    .raw()
    .toBuffer();
}

export async function matchesMascotPhoto(image, { width, height }) {
  if (Math.min(width, height) < 24) return false;
  // Reuse the same mascot samples across uploads.
  references ??= Promise.all(
    expressions.flatMap((expression) => {
      const path = fileURLToPath(
        new URL(`../../frontend/public/brand/${expression}.webp`, import.meta.url),
      );
      return backgrounds.map((background) =>
        thumbnail(sharp(path), background),
      );
    }),
  ).catch(() => {
    console.warn("Could not load Wellora mascot reference images.");
    return [];
  });
  const [candidate, samples] = await Promise.all([
    thumbnail(image.clone(), backgrounds[0]).catch(() => null),
    references,
  ]);
  if (!candidate) return false;
  // Tolerate resizing, screenshot backgrounds and compression while requiring
  // a close match to one of Wellora's actual illustrations.
  return samples.some(
    (sample) =>
      candidate.reduce(
        (total, value, index) => total + Math.abs(value - sample[index]),
        0,
      ) <
      candidate.length * 16,
  );
}
