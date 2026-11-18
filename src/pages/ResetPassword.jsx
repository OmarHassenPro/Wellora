import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Brand, Field } from "../components/UI";
import { post } from "../lib/api";

export default function ResetPassword() {
  const { hash, search } = useLocation();
  const token = new URLSearchParams(hash.slice(1) || search).get("token");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function reset(event) {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    try {
      await post("/auth/reset-password", { token, password });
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
      ) : token ? (
        <form onSubmit={reset}>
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
          {status && (
            <p role="alert" className="form-error">
              {status}
            </p>
          )}
          <button className="btn-primary" disabled={busy}>
            Update password
          </button>
        </form>
      ) : (
        <p>
          Open the reset link from your email, or request a new link from the
          sign-in form.
        </p>
      )}
      <Link to="/">Back to sign in</Link>
    </main>
  );
}
