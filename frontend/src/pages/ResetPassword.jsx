import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Brand, Field } from "../components/shared/UI";
import { post } from "../lib/api";

export default function ResetPassword() {
  const { hash, search } = useLocation();
  // Prefer the URL fragment so the token stays out of the initial HTTP request.
  const linkToken = new URLSearchParams(hash.slice(1) || search).get("token");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [status, setStatus] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function reset(event) {
    event.preventDefault();
    // Catch typing mismatches before sending the recovery token.
    if (password !== confirmation) {
      setStatus("The passwords do not match.");
      return;
    }
    // Block repeat submissions while the reset is pending.
    setBusy(true);
    setStatus("");
    try {
      // Use the typed code when the link carries no token.
      await post("/auth/reset-password", {
        // Accept a pasted recovery code when the user did not arrive via the email link.
        token: linkToken || code.trim(),
        // The confirmation field stays in the browser.
        password,
      });
      // Replace the form only after the server accepts the reset.
      setDone(true);
    } catch (error) {
      setStatus(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-reset panel">
      <Brand />
      <h1>Reset your password</h1>
      {done ? (
        <p role="status">
          Your password has been updated. Sign in with the new password.
        </p>
      ) : (
        <form onSubmit={reset}>
          {!linkToken && (
            <>
              <p>Enter the one-time recovery code from your Wellora email.</p>
              <Field
                label="Recovery code"
                name="reset-code"
                // Let supported browsers suggest the emailed code.
                autoComplete="one-time-code"
                spellCheck={false}
                minLength={43}
                maxLength={43}
                value={code}
                onChange={(event) => setCode(event.target.value.trim())}
                required
              />
            </>
          )}
          <Field
            label="New password"
            name="reset-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <Field
            label="Confirm new password"
            name="reset-confirm"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            required
          />
          {status && (
            <p role="alert" className="form-error">
              {status}
            </p>
          )}
          <button className="btn-primary" disabled={busy}>
            Update password
          </button>
        </form>
      )}
      <Link to="/" reloadDocument={done}>
        Back to sign in
      </Link>
    </main>
  );
}
