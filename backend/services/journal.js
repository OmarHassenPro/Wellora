import { memberState } from "../routes/auth.js";
import { HttpError } from "../utils/http.js";
import { Journal } from "../../database/models.js";

// Centralize the version check so two tabs cannot silently overwrite each other's changes.
export async function saveJournal(user, revision, data) {
  // MongoDB checks the revision and increments it in one write. If two tabs save
  // the same revision, only the first succeeds and the other gets a 409.
  const result = await Journal.updateOne(
    { owner: user._id, revision },
    { $set: data, $inc: { revision: 1 } },
    { runValidators: true },
  );
  // Report a conflict when the expected revision cannot be updated.
  if (result.modifiedCount !== 1) {
    // Let the client reload current data instead of retrying an outdated write blindly.
    throw new HttpError(409, "Your records changed in another session. Review the latest changes and try again.");
  }
  // Return fresh member state so the client gets the new revision.
  return memberState(user);
}
