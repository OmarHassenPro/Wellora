import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { today } from "../../lib/core";

export default function MealSkipButton({ entry }) {
  const { mutate, notify } = useApp();
  const [busy, setBusy] = useState(false);
  if (entry.date > today()) return null;

  async function toggle() {
    setBusy(true);
    try {
      await mutate("/planner/entry/skip", {
        id: entry.id,
        skipped: !entry.skipped,
      });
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
