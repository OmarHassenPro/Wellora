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

// Convert the upload limit to bytes for File.size.
const maxPhotoSize = 8 * 1024 * 1024;

// Return an editable estimate to the log instead of saving the provider response directly.
export default function FoodEstimate({
  onHide,
  onDraft,
  onManual,
  initialMode = "",
}) {
  const { user } = useApp();
  // Use the current terms version to determine consent.
  const accepted = hasAcceptedTerms(user);
  // Load available input methods from the backend for this membership.
  const [availability, setAvailability] = useState(null);
  const [description, setDescription] = useState("");
  const [file, setFile] = useState(null);
  const [preset, setPreset] = useState("");
  const [mode, setMode] = useState(initialMode);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  // Separate estimation failures from photo selection errors.
  const [estimateError, setEstimateError] = useState("");
  // A mascot match is a successful response without any nutrition fields.
  const [mascotReply, setMascotReply] = useState("");
  // A file selection problem can be resolved locally without retrying the estimate service.
  const [photoError, setPhotoError] = useState("");
  const [busy, setBusy] = useState(false);
  // Keep a cancellation handle across renders.
  const request = useRef(null);

  useEffect(() => {
    // Give initial capability loading its own cancellation signal.
    const controller = new AbortController();
    api("/ai", { signal: controller.signal })
      .then(setAvailability)
      .catch((error) => {
        if (error.name !== "AbortError") setLoadError(error.message);
      });
    return () => controller.abort();
  }, [attempt]);

  // Stop processing a reply after the estimator closes.
  useEffect(() => () => request.current?.abort(), []);

  // Use the server's portion choices so the submitted key matches a known preset.
  const presets = availability?.foodPresets || [];
  // Build the mode picker from the capabilities returned by the server.
  const methods = [
    ["photo", "Meal photo", "camera", availability?.photos],
    ["preset", "Common meals", "food", presets.length > 0],
    ["text", "Description", "text", availability?.text],
  ].filter(([, , , enabled]) => enabled);
  // Fall back to an available method if access changes.
  const activeMode = methods.some(([key]) => key === mode)
    ? mode
    : methods[0]?.[0];
  // Use the first preset until the member chooses another.
  const activePreset = preset || presets[0]?.id;
  // Readiness depends on the active mode, so text estimates need no image.
  const ready =
    activeMode === "preset"
      ? Boolean(activePreset)
      : accepted &&
        (activeMode === "photo"
          ? Boolean(file) && !mascotReply
          : description.trim().length >= 4);

  // Handle dismissal separately from accepting a draft.
  function dismiss() {
    request.current?.abort();
    onHide();
  }

  // Allow manual logging when estimation is unavailable.
  function logManually() {
    // Discard any pending estimate when switching to manual entry.
    request.current?.abort();
    onManual();
  }

  function selectPhoto(nextFile) {
    const tooLarge = nextFile?.size > maxPhotoSize;
    // Drop oversized selections before a request can start.
    setFile(tooLarge ? null : nextFile);
    setPhotoError(tooLarge ? "Choose an image 8 MB or smaller." : "");
    setEstimateError("");
    setMascotReply("");
  }

  // Choose a request format from the active estimation method.
  async function analyze(event) {
    event.preventDefault();
    // Block double submissions before React redraws the button.
    // Ignore another estimate while the first request is pending.
    if (!ready || request.current) return;

    const controller = new AbortController();
    request.current = controller;
    setEstimateError("");
    setBusy(true);
    try {
      let body;
      // Use a separate endpoint for image uploads.
      let path = "/ai/food";
      if (activeMode === "photo") {
        path = "/ai/food-photo";
        // Keep the photo binary in a multipart request.
        body = new FormData();
        body.set("photo", file);
      } else {
        body =
          // Send the preset key so the server can resolve its description.
          activeMode === "preset"
            ? { preset: activePreset }
            : { description: description.trim() };
      }
      // Request a draft for review before adding a journal entry.
      const draft = await api(path, {
        method: "POST",
        signal: controller.signal,
        body,
      });
      // Discard results for a dismissed estimator.
      if (controller.signal.aborted) return;
      // A mascot reply has no nutrition values to log.
      if (draft.kind === "mascot") setMascotReply(draft.message);
      else onDraft(draft);
    } catch (error) {
      // Show request failures only while this estimate is still active.
      if (!controller.signal.aborted) setEstimateError(error.message);
    } finally {
      request.current = null;
      // Let the current request clear its loading state.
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
                  // Clear the load failure before attempting another fetch.
                  setLoadError("");
                  // Retry only the capabilities lookup after a loading failure.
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
              // Group related input methods under one accessible name.
              aria-label="Estimate method"
            >
              {methods.map(([key, label, icon]) => (
                <button
                  key={key}
                  type="button"
                  disabled={busy}
                  // Expose the selected method independently of color.
                  aria-pressed={activeMode === key}
                  onClick={() => {
                    setMode(key);
                    // Do not carry an error across estimation methods.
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
                  // Associate preset instructions with the selector.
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
                  // Reuse file validation for replacement photos.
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
                  // Editing the description invalidates its earlier error.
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
              // Wait for valid input and the previous request to finish.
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
