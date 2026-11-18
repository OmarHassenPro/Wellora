import { useEffect, useState } from "react";
import { Dialog, Field } from "./UI";
import PhotoField from "./PhotoField";
import { api, post } from "../lib/api";

export default function FoodEstimate({ onHide, onDraft }) {
  const [availability, setAvailability] = useState(null);
  const [description, setDescription] = useState("");
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState("text");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api("/ai", { signal: controller.signal })
      .then((data) => {
        setAvailability(data);
        if (!data.text && data.photos) setMode("photo");
      })
      .catch((error) => {
        if (error.name !== "AbortError") setError(error.message);
      });
    return () => controller.abort();
  }, []);

  async function analyze(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "photo") {
        const body = new FormData();
        body.set("photo", file);
        body.set("consent", String(consent));
        onDraft(await post("/ai/food-photo", body));
      } else onDraft(await post("/ai/food", { description, consent }));
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog show onHide={onHide} title="Estimate a meal with AI">
      {!availability && !error && (
        <p role="status">Checking eligible providers…</p>
      )}
      {availability && !availability.text && !availability.photos && (
        <p>
          AI food estimation is unavailable in this setup. You can still enter
          meals manually or use the recipe catalogue.
        </p>
      )}
      {availability && (availability.text || availability.photos) && (
        <form onSubmit={analyze}>
          <div className="action-row">
            {[
              ["text", "Food description"],
              ["photo", "Food photo"],
            ]
              .filter(([key]) =>
                key === "text" ? availability.text : availability.photos,
              )
              .map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={mode === key ? "btn-primary" : "btn-soft"}
                  onClick={() => {
                    setMode(key);
                    setConsent(false);
                  }}
                >
                  {label}
                </button>
              ))}
          </div>
          {mode === "photo" ? (
            <>
              <p>
                Choose a food-only photo with the meal centred in the square
                preview.
              </p>
              <PhotoField
                name="estimate-photo"
                file={file}
                onChange={setFile}
                crop
                onRemove={() => setFile(null)}
                label="Food-only photo"
              />
            </>
          ) : (
            <Field
              label="Food and approximate quantity"
              name="ai-food-description"
              value={description}
              maxLength={300}
              minLength={4}
              onChange={(event) => setDescription(event.target.value)}
              required
            />
          )}
          <label className="check-label">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              required
            />
            Share this{" "}
            {mode === "photo" ? "cropped food-only photo" : "food description"}{" "}
            with an eligible AI provider.
          </label>
          <p className="form-hint">
            The result is an editable estimate. Review and confirm it before it
            enters your daily totals.
          </p>
          <button
            className="btn-primary"
            disabled={busy || !consent || (mode === "photo" && !file)}
          >
            {busy ? "Analyzing…" : "Analyze"}
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </Dialog>
  );
}
