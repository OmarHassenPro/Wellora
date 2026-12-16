import { ingredientIcon } from "../data/ingredientIcons.js";

export const offlineShoppingKey = "wellora-offline-shopping";

// Remove the saved copy when it should no longer be accessible on this device.
export function clearOfflineShopping() {
  try {
    localStorage.removeItem(offlineShoppingKey);
  } catch {
    /* Storage can be disabled. */
  }
}

// Prepare a snapshot for the offline page while the online account is available.
export async function openOfflineShopping(user, list) {
  // Offline support depends on a secure browser context with service workers.
  if (!navigator.serviceWorker || !window.isSecureContext)
    throw new Error(
      "Offline shopping needs a secure connection and a browser with offline support.",
    );
  const worker = await navigator.serviceWorker.register("/offline-shop/sw.js");
  const installing = worker.installing || worker.waiting;
  // Wait for the offline cache on the first visit.
  if (!worker.active && installing)
    await new Promise((resolve, reject) => {
      installing.addEventListener("statechange", () => {
        if (installing.state === "activated") resolve();
        if (installing.state === "redundant")
          reject(new Error("Could not cache the offline checklist."));
      });
      // Activation may have finished before the listener was attached.
      if (installing.state === "activated") resolve();
      // Stop waiting when the worker being installed is discarded.
      if (installing.state === "redundant")
        reject(new Error("Could not cache the offline checklist."));
    });
  if (!worker.active)
    throw new Error(
      "The checklist is still getting ready. Try again in a moment.",
    );
  let previous;
  try {
    previous = JSON.parse(localStorage.getItem(offlineShoppingKey));
  } catch {
    /* Replace invalid data. */
  }
  // Keep unsynced checks only for the same member and week.
  const retain = previous?.account === user.id && previous?.week === list.week;
  const checked =
    user.shoppingChecks?.find((row) => row.week === list.week)?.checked || [];
  localStorage.setItem(
    offlineShoppingKey,
    JSON.stringify({
      account: user.id,
      week: list.week,
      savedAt: Date.now(),
      // Only outstanding purchases need to be available on the offline checklist.
      rows: list.items
        .filter((row) => !row.purchased)
        .slice(0, 500)
        .map((row) => ({
          id: row.id,
          name: row.name || row.ingredientName,
          store: row.store,
          ingredientName: row.ingredientName,
          emoji: ingredientIcon(row),
          quantity: row.count
            ? row.priceDetails?.sale === "by-weight"
              ? row.purchaseQuantity + " " + row.unit
              : row.count + " pack(s)"
            : "",
        })),
      checked,
      pending: retain ? previous.pending : [],
    }),
  );
  window.location.assign("/offline-shop/index.html");
}
