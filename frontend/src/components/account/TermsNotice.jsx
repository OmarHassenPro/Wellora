import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import { termsVersion } from "../../lib/terms";

export default function TermsNotice() {
  const { user, mutate } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Anonymous visitors have no account on which to record acceptance.
  if (!user) return null;
  // Shared accounts cannot accept terms for individual members.
  if (user.demo)
    return (
      <p className="form-hint">
        Use a personal account to enable AI features that send your content.
      </p>
    );
  return (
    <div className="note-box">
      <p>
        Review the{" "}
        {/* Open the terms separately so reviewing them preserves the current form. */}
        <Link to="/terms" target="_blank" rel="noopener noreferrer">
          Terms of Service and Privacy Notice
        </Link>{" "}
        before using AI with your content. This is a one-time step for this
        version.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn-soft"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            // Record which version the member accepted.
            await mutate("/auth/terms", { termsVersion });
          } catch (error) {
            // Keep the acceptance control usable after a failed update.
            setError(error.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Saving…" : "Accept terms"}
      </button>
    </div>
  );
}
