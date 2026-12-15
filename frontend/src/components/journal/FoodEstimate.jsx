import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Dialog,
  Field,
  Icon,
  PandaMessage,
  PremiumBadge,
  WorkingStatus,
} from "../shared/UI";
import PhotoField from "../shared/PhotoField";
import { api } from "../../lib/api";
import { useApp } from "../../context/AppContext";
import { hasAcceptedTerms } from "../../lib/terms";
import TermsNotice from "../account/TermsNotice";

const maxPhotoSize = 8 * 1024 * 1024;

export default function FoodEstimate({
  onHide,
  onDraft,
  onManual,
  initialMode = "",
}) {
  const { user } = useApp();
  const accepted = hasAcceptedTerms(user);
  const [availability, setAvailability] = useState(null);
  const [description, setDescription] = useState("");
  const [file, setFile] = useState(null);
  const [preset, setPreset] = useState("");
  const [mode, setMode] = useState(initialMode);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [estimateError, setEstimateError] = useState("");
  const [mascotReply, setMascotReply] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    api("/ai", { signal: controller.signal })
      .then(setAvailability)
      .catch((error) => {
        if (error.name !== "AbortError") setLoadError(error.message);
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => () => request.current?.abort(), []);

  const presets = availability?.foodPresets || [];
  const methods = [
    ["photo", "Meal photo", "camera", availability?.photos],
    ["preset", "Common meals", "food", presets.length > 0],
    ["text", "Description", "text", availability?.text],
  ].filter(([, , , enabled]) => enabled);
  const activeMode = methods.some(([key]) => key === mode)
    ? mode
    : methods[0]?.[0];
  const activePreset = preset || presets[0]?.id;
  const ready =
    activeMode === "preset"
      ? Boolean(activePreset)
      : accepted &&
        (activeMode === "photo"
          ? Boolean(file) && !mascotReply
          : description.trim().length >= 4);

  function dismiss() {
    request.current?.abort();
    onHide();
  }

  function logManually() {
    // Discard any pending estimate when switching to manual entry.
    request.current?.abort();
    onManual();
  }

  function selectPhoto(nextFile) {
    const tooLarge = nextFile?.size > maxPhotoSize;
    setFile(tooLarge ? null : nextFile);
    setPhotoError(tooLarge ? "Choose an image 8 MB or smaller." : "");
    setEstimateError("");
    setMascotReply("");
  }

  async function analyze(event) {
    event.preventDefault();
    // Block double submissions before React redraws the button.
    if (!ready || request.current) return;

    const controller = new AbortController();
    request.current = controller;
    setEstimateError("");
    setBusy(true);
    try {
      let body;
      let path = "/ai/food";
      if (activeMode === "photo") {
        path = "/ai/food-photo";
        body = new FormData();
        body.set("photo", file);
      } else {
        body =
          activeMode === "preset"
            ? { preset: activePreset }
            : { description: description.trim() };
      }
      const draft = await api(path, {
        method: "POST",
        signal: controller.signal,
        body,
      });
      if (controller.signal.aborted) return;
      if (draft.kind === "mascot") setMascotReply(draft.message);
      else onDraft(draft);
    } catch (error) {
      if (!controller.signal.aborted) setEstimateError(error.message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <Dialog show onHide={dismiss} title="Estimate nutrition" scrollable>
      {!availability && (
        <div className="ai-panel">
          {loadError ? (
            <>
              <PandaMessage
                expression="worried"
                size={32}
                role="alert"
                className="form-error"
              >
                {loadError}
              </PandaMessage>
              <button
                className="btn-soft"
                type="button"
                onClick={() => {
                  setLoadError("");
                  setAttempt((previous) => previous + 1);
                }}
              >
                Try again
              </button>
            </>
          ) : (
            <WorkingStatus mascot>
              Checking available estimate methods…
            </WorkingStatus>
          )}
          <button className="text-button" type="button" onClick={logManually}>
            Log manually
          </button>
        </div>
      )}
      {availability && methods.length === 0 && (
        <div className="ai-panel">
          <PandaMessage expression="worried" size={32}>
            AI food estimation is unavailable in this setup.
          </PandaMessage>
          <button className="btn-primary" type="button" onClick={logManually}>
            Log manually
          </button>
        </div>
      )}
      {availability && methods.length > 0 && (
        <form className="ai-panel estimate-form" onSubmit={analyze}>
          {methods.length > 1 && (
            <div
              className="ai-mode-picker"
              role="group"
              aria-label="Estimate method"
            >
              {methods.map(([key, label, icon]) => (
                <button
                  key={key}
                  type="button"
                  disabled={busy}
                  aria-pressed={activeMode === key}
                  onClick={() => {
                    setMode(key);
                    setEstimateError("");
                  }}
                >
                  <Icon name={icon} size={16} /> {label}
                </button>
              ))}
            </div>
          )}
          <fieldset className="ai-controls" disabled={busy}>
            {activeMode === "preset" && (
              <Field label="Common meal" id="ai-food-preset">
                <select
                  id="ai-food-preset"
                  value={activePreset}
                  aria-describedby="ai-food-preset-hint"
                  onChange={(event) => {
                    setPreset(event.target.value);
                    setEstimateError("");
                  }}
                >
                  {presets.map(({ id, label }) => (
                    <option value={id} key={id}>
                      {label}
                    </option>
                  ))}
                </select>
                <small id="ai-food-preset-hint">
                  Get a reference estimate for a standard portion.
                </small>
              </Field>
            )}
            {activeMode === "photo" && (
              <div className="estimate-upload">
                <p className="form-hint">
                  Use a clear photo and keep the full serving inside the square.
                </p>
                <PhotoField
                  name="estimate-photo"
                  file={file}
                  onChange={selectPhoto}
                  crop
                  onRemove={() => selectPhoto(null)}
                  label="Food-only photo"
                  error={photoError}
                />
              </div>
            )}
            {activeMode === "text" && (
              <Field
                label="Food and approximate quantity"
                id="ai-food-description"
              >
                <textarea
                  id="ai-food-description"
                  value={description}
                  rows={3}
                  maxLength={300}
                  minLength={4}
                  placeholder="1 cup of lentil soup and 1 slice of bread"
                  required
                  onChange={(event) => {
                    setDescription(event.target.value);
                    setEstimateError("");
                  }}
                />
              </Field>
            )}
          </fieldset>
          {activeMode !== "preset" && !accepted && <TermsNotice />}
          <p className="form-hint ai-sharing estimate-hint">
            <Icon name="info" size={16} />
            <span>
              {activeMode === "photo" &&
                "The cropped photo may be sent to an AI provider. "}
              {activeMode === "text" &&
                "Your description is sent to an AI provider. "}
              You can edit the estimate before adding it to your log.
            </span>
          </p>
          {busy && (
            <WorkingStatus mascot>
              {activeMode === "photo"
                ? "Estimating calories from your meal photo…"
                : "Estimating nutrition…"}
            </WorkingStatus>
          )}
          {estimateError && (
            <PandaMessage
              expression="worried"
              size={32}
              role="alert"
              className="form-error"
            >
              {estimateError}
            </PandaMessage>
          )}
          {activeMode === "photo" && mascotReply && (
            <PandaMessage
              expression="happy"
              size={48}
              className="estimate-mascot-reply"
            >
              {mascotReply}
            </PandaMessage>
          )}
          <div className="action-row">
            <button
              className="btn-primary"
              type="submit"
              disabled={busy || !ready}
            >
              <Icon name="spark" size={17} />
              {activeMode === "photo"
                ? "Estimate from photo"
                : activeMode === "preset"
                  ? "Get estimate"
                  : "Analyze"}
            </button>
            <button className="btn-soft" type="button" onClick={logManually}>
              Log manually
            </button>
          </div>
        </form>
      )}
      {availability?.photoUpgrade && (
        <div className="estimate-upgrade">
          <PremiumBadge>Pro</PremiumBadge>
          <span>Estimate calories and macros from a meal photo.</span>
          <Link
            to="/my-plan"
            state={{ returnTo: "/food-log" }}
            onClick={dismiss}
          >
            Explore Pro <Icon name="arrow" size={15} />
          </Link>
        </div>
      )}
      {availability && !availability.photos && !availability.photoUpgrade && (
        <p className="form-hint">
          Meal photos need an AI vision provider on this server. You can still
          estimate a common meal or log one manually.
        </p>
      )}
    </Dialog>
  );
}
