import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { Dialog, Field, Icon, PandaMessage } from "../shared/UI";

// Use the browser locale for device timestamps.
const signInTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export default function SignInSessions({
  passwordGrant,
  dismissPasswordChange,
}) {
  // Use the shared account actions so revoking this device updates global state.
  const { mutate, revokeSession } = useApp();
  const [reviewOpen, setReviewOpen] = useState(false);
  // Keep verified device details local to this dialog.
  const [review, setReview] = useState(null);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  // The password-change prompt takes priority over session review.
  const mode = passwordGrant
    ? "changed"
    : reviewOpen
      ? review
        ? "review"
        : "verify"
      : null;

  // Closing the review clears the temporary access state.
  function close() {
    // Keep the dialog open until the pending action resolves.
    if (pending) return;
    dismissPasswordChange();
    setReviewOpen(false);
    // Discard the session list and its temporary grant on close.
    setReview(null);
    setError("");
  }

  // Require a fresh review when switching from password changes.
  function startReview() {
    dismissPasswordChange();
    setReviewOpen(true);
    // Discard earlier verification before requesting a fresh review.
    setReview(null);
    setError("");
  }

  // Only request the session list after the member verifies their password.
  async function unlock(event) {
    event.preventDefault();
    // Prevent simultaneous verification and sign-out requests.
    if (pending) return;
    // Capture the submitting form before awaiting the server response.
    const form = event.currentTarget;
    // Read the password only on submission.
    const password = new FormData(form).get("password");
    // Clear the password field before waiting for the response.
    form.reset();
    setError("");
    setPending("verify");
    try {
      // Load device details only after password verification.
      setReview(await mutate("/auth/sessions", { password }));
    } catch (error) {
      setError(error.message);
    } finally {
      // Allow another verification attempt after failure.
      setPending("");
    }
  }

  // Use the selected session scope to distinguish a single device from a wider sign-out.
  async function signOut(sessionId) {
    // Serialize revocations to avoid conflicting device lists.
    if (pending) return;
    setError("");
    // Track a single row or the entire list as busy.
    setPending(sessionId || "all");
    try {
      const result = await revokeSession({
        // Use the password-change grant or the session review grant.
        grant: passwordGrant || review?.grant,
        sessionId,
      });
      if (result)
        // Preserve the review grant when replacing the device list.
        setReview((previous) => ({ ...previous, sessions: result.sessions }));
    } catch (error) {
      // Ask for the password again when the review grant expires.
      if (error.details?.code === "SESSION_PASSWORD_REQUIRED") startReview();
      setError(error.message);
    } finally {
      // Release the pending action even on a failed verification.
      setPending("");
    }
  }

  return (
    <>
      <button
        type="button"
        className="btn-soft session-open"
        onClick={startReview}
      >
        <Icon name="lock" size={16} /> View sign-in sessions
      </button>
      <Dialog
        show={Boolean(mode)}
        title={mode === "changed" ? "Password changed" : "Sign-in sessions"}
        onHide={close}
        scrollable
        className="session-dialog"
      >
        {mode === "changed" && (
          <>
            <PandaMessage expression="happy" size={60}>
              Your new password is ready. What would you like to do with the
              devices already signed in?
            </PandaMessage>
            <div className="session-actions">
              <button
                type="button"
                className="btn-primary"
                // Avoid opening a second flow during a device request.
                disabled={Boolean(pending)}
                // Switch from password confirmation to device review.
                onClick={startReview}
              >
                Check sessions
              </button>
              <button
                type="button"
                className="btn-soft"
                disabled={Boolean(pending)}
                // Keeping sessions open requires no revocation request.
                onClick={close}
              >
                Keep all sessions open
              </button>
              <button
                type="button"
                className="btn-danger-soft"
                disabled={Boolean(pending)}
                // Omitting a device ID targets every session.
                onClick={() => signOut()}
              >
                {pending === "all"
                  ? "Signing out…"
                  : "Sign out of all sessions"}
              </button>
            </div>
          </>
        )}
        {mode === "verify" && (
          <form onSubmit={unlock}>
            <p className="muted">
              Enter your current password to view and manage your active
              sign-ins.
            </p>
            <Field
              id="session-password"
              name="password"
              label="Password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              autoFocus
              required
            />
            <div className="dialog-actions">
              <button
                type="submit"
                className="btn-primary"
                // Block repeated password checks while verification runs.
                disabled={Boolean(pending)}
              >
                {pending ? "Checking…" : "View sessions"}
              </button>
            </div>
          </form>
        )}
        {mode === "review" && (
          <>
            <p className="muted">
              Sign-in times use your device’s time zone. Locations are
              approximate.
            </p>
            <ul className="session-list">
              {[...review.sessions]
                // Sort the current device ahead of other sessions.
                .sort((a, b) => Number(b.current) - Number(a.current))
                .map((session) => (
                  <li key={session.id} className="session-row">
                    <div>
                      <strong>{session.device || "Unknown device"}</strong>
                      {session.current && (
                        <span className="session-current">This session</span>
                      )}
                      <p>{session.location || "Location unavailable"}</p>
                      <time dateTime={session.signedInAt}>
                        Signed in{" "}
                        {signInTime.format(new Date(session.signedInAt))}
                      </time>
                    </div>
                    <button
                      type="button"
                      className="btn-soft"
                      disabled={Boolean(pending)}
                      // Identify the current device in the accessible action name.
                      aria-label={
                        session.current
                          ? "Sign out of this session"
                          : `Sign out of ${session.device || "unknown device"}`
                      }
                      // Pass the session ID so other devices stay connected.
                      onClick={() => signOut(session.id)}
                    >
                      {pending === session.id ? "Signing out…" : "Sign out"}
                    </button>
                  </li>
                ))}
            </ul>
            <p className="form-hint">
              <a href="https://db-ip.com/" target="_blank" rel="noreferrer">
                IP Geolocation by DB-IP
              </a>
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="btn-danger-soft"
                disabled={Boolean(pending)}
                // Leave the ID unset for account-wide revocation.
                onClick={() => signOut()}
              >
                {pending === "all"
                  ? "Signing out…"
                  : "Sign out of all sessions"}
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </Dialog>
    </>
  );
}
