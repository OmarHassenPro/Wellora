import { api, post } from "./api.js";

export async function savePhoto(file, kind, crop = false) {
  // FormData keeps the image binary and the upload options in one request.
  const body = new FormData();
  body.set("photo", file);
  body.set("kind", kind);
  body.set("crop", String(crop));
  // Store the returned ID on the record instead of embedding image bytes.
  return (await post("/photos", body)).id;
}

// Encode the identifier as a single URL path segment.
export const photoUrl = (id) => `/api/photos/${encodeURIComponent(id)}`;
// Clearing an empty selection should not issue a delete request.
export const removePhoto = (id) =>
  id
    ? api(`/photos/${encodeURIComponent(id)}`, { method: "DELETE" })
    : Promise.resolve();
