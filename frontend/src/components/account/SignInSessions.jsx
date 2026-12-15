import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { Dialog, Field, Icon, PandaMessage } from "../shared/UI";

const signInTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export default function SignInSessions({
  passwordGrant,
  dismissPasswordChange,
}) {
  const { mutate, revokeSession } = useApp();
  const [reviewOpen, setReviewOpen] = useState(false);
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

  function close() {
    if (pending) return;
    dismissPasswordChange();
    setReviewOpen(false);
    setReview(null);
    setError("");
  }

  function startReview() {
    dismissPasswordChange();
    setReviewOpen(true);
    setReview(null);
    setError("");
  }

  async function unlock(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const password = new FormData(form).get("password");
    form.reset();
    setError("");
    setPending("verify");
    try {
      setReview(await mutate("/auth/sessions", { password }));
    } catch (error) {
      setError(error.message);
    } finally {
      setPending("");
    }
  }

  async function signOut(sessionId) {
    if (pending) return;
    setError("");
    setPending(sessionId || "all");
    try {
      const result = await revokeSession({
        grant: passwordGrant || review?.grant,
        sessionId,
      });
      if (result)
        setReview((previous) => ({ ...previous, sessions: result.sessions }));
    } catch (error) {
      // Ask for the password again when the review grant expires.
      if (error.details?.code === "SESSION_PASSWORD_REQUIRED") startReview();
      setError(error.message);
    } finally {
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
                disabled={Boolean(pending)}
                onClick={startReview}
              >
                Check sessions
              </button>
              <button
                type="button"
                className="btn-soft"
                disabled={Boolean(pending)}
                onClick={close}
              >
                Keep all sessions open
              </button>
              <button
                type="button"
                className="btn-danger-soft"
                disabled={Boolean(pending)}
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
                      aria-label={
                        session.current
                          ? "Sign out of this session"
                          : `Sign out of ${session.device || "unknown device"}`
                      }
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
