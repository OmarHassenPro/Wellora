import { api, post } from "./api.js";

export async function savePhoto(file, kind, crop = false) {
  const body = new FormData();
  body.set("photo", file);
  body.set("kind", kind);
  body.set("crop", String(crop));
  return (await post("/photos", body)).id;
}

export const photoUrl = (id) => `/api/photos/${encodeURIComponent(id)}`;
export const removePhoto = (id) =>
  id
    ? api(`/photos/${encodeURIComponent(id)}`, { method: "DELETE" })
    : Promise.resolve();
