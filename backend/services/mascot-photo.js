import { fileURLToPath } from "node:url";
import sharp from "sharp";

const expressions = [
  "coach-panda",
  "panda-thinking",
  "panda-worried",
  "panda-sad",
];
// Compare against both light and dark versions of a transparent background.
const backgrounds = ["#ffffff", "#192128"];
let references;

// Use a common thumbnail size so different upload resolutions can be compared.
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

// Compare with the mascot before the food estimator sends an image externally.
export async function matchesMascotPhoto(image, { width, height }) {
  // Very small images lack enough detail for a reliable match.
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
  // A failed thumbnail comparison must not trigger the mascot reply.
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
