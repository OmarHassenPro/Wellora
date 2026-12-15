import { memberState } from "../routes/auth.js";
import { HttpError } from "../utils/http.js";
import { Journal } from "../../database/models.js";

export async function saveJournal(user, revision, data) {
  const result = await Journal.updateOne(
    { owner: user._id, revision },
    { $set: data, $inc: { revision: 1 } },
    { runValidators: true },
  );
  if (result.modifiedCount !== 1) {
    throw new HttpError(409, "Your records changed in another session. Review the latest changes and try again.");
  }
  return memberState(user);
}
