import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { today } from "../../lib/core";

// Identify the scheduled occurrence because a recipe may appear several times.
export default function MealSkipButton({ entry }) {
  const { mutate, notify } = useApp();
  const [busy, setBusy] = useState(false);
  // Only past and present meals can be marked as skipped.
  if (entry.date > today()) return null;

  // Use the current skip state to support undo through the same control.
  async function toggle() {
    setBusy(true);
    try {
      await mutate("/planner/entry/skip", {
        id: entry.id,
        skipped: !entry.skipped,
      });
      // The captured entry still holds the previous skip state.
      notify(entry.skipped ? "Meal restored." : "Meal skipped.");
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" className="btn-soft" disabled={busy} onClick={toggle}>
      {busy ? "Saving…" : entry.skipped ? "Restore meal" : "Skip meal"}
    </button>
  );
}
