function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("wellora-photos", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("photos");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function savePhoto(file, id) {
  if (!file.type.startsWith("image/")) throw Error("Choose an image file.");
  if (file.size > 5 * 1024 * 1024)
    throw Error("Choose an image smaller than 5 MB.");
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").put(file, id);
    tx.oncomplete = () => {
      db.close();
      resolve(id);
    };
    tx.onerror = () => {
      db.close();
      reject(Error("The photo could not be saved on this device."));
    };
  });
}
export async function loadPhoto(id) {
  if (!id) return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos");
    const r = tx.objectStore("photos").get(id);
    r.onsuccess = () => {
      db.close();
      resolve(r.result ? URL.createObjectURL(r.result) : null);
    };
    r.onerror = () => reject(r.error);
  });
}
export async function removePhoto(id) {
  if (!id) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("photos", "readwrite");
    tx.objectStore("photos").delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}
