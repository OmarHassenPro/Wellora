import { useState } from "react";
import { useApp } from "../context/AppContext";
import { usernameChangePriceCents } from "../data/plans";
import { usernameHint, usernamePattern } from "../lib/username";
import { Dialog, Field } from "./UI";
import SignInSessions from "./SignInSessions";

const renamePrice = `$${(usernameChangePriceCents / 100).toFixed(2)} USD`;
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Africa/Tunis",
});

export default function AccountIdentity() {
  const { user, mutate, changePassword, notify } = useApp();
  const [username, setUsername] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordGrant, setPasswordGrant] = useState(null);
  const [busy, setBusy] = useState("");
  const [confirmPurchase, setConfirmPurchase] = useState(false);
  const { priceCents, nextFreeAt } = user.usernameChange ?? {};
  const paymentRequired = priceCents > 0;
  const candidate = username.trim().toLowerCase();
  const canChange = !paymentRequired || user.simulatedCheckout;
  const openPurchase =
    confirmPurchase && paymentRequired && user.simulatedCheckout;

  async function saveUsername(purchaseApproved) {
    setBusy("username");
    setUsernameError("");
    try {
      const { user: updated } = await mutate("/auth/change-username", {
        username: candidate,
        confirmPurchase: purchaseApproved,
      });
      setUsername("");
      setConfirmPurchase(false);
      notify(`Username changed to @${updated.username}.`);
    } catch (error) {
      setConfirmPurchase(false);
      setUsernameError(error.message);
    } finally {
      setBusy("");
    }
  }

  function requestUsernameChange(event) {
    event.preventDefault();
    if (busy || !canChange || !candidate || candidate === user.username) return;
    setUsernameError("");
    if (!usernamePattern.test(candidate)) {
      setUsernameError(usernameHint);
      return;
    }
    if (paymentRequired) setConfirmPurchase(true);
    else void saveUsername(false);
  }

  async function savePassword(event) {
    event.preventDefault();
    if (busy) return;
    setPasswordError("");
    const form = event.currentTarget;
    const values = new FormData(form);
    const newPassword = values.get("newPassword");
    if (newPassword !== values.get("confirmPassword")) {
      setPasswordError("The new passwords don’t match.");
      return;
    }
    setBusy("password");
    try {
      const { signOutGrant } = await changePassword({
        currentPassword: values.get("currentPassword"),
        newPassword,
      });
      form.reset();
      setPasswordGrant(signOutGrant);
    } catch (error) {
      setPasswordError(error.message);
    } finally {
      setBusy("");
    }
  }

  return (
    <section className="panel" id="sign-in-details">
      <h2>Sign-in details</h2>
      <p className="muted">
        You sign in with @{user.username} or {user.email}.
      </p>
      {user.demo ? (
        <p className="muted">
          The shared classroom account has fixed sign-in details.
        </p>
      ) : (
        <>
          <details className="history-entry">
            <summary>Change username</summary>
            <form onSubmit={requestUsernameChange}>
              <p className="form-hint">
                {paymentRequired
                  ? `Changing your username costs ${renamePrice}.`
                  : "Your next username change is free."}
                {nextFreeAt &&
                  ` Your next free Pro change is available on ${dateFormat.format(new Date(nextFreeAt))} (Tunis time).`}
                {paymentRequired &&
                  !nextFreeAt &&
                  user.membership?.tier !== "pro" &&
                  " Pro includes one free change every seven days."}
                {!canChange &&
                  " Checkout is currently unavailable for this account."}
              </p>
              <Field
                id="change-username"
                name="username"
                label="New username"
                autoComplete="username"
                autoCapitalize="none"
                maxLength={30}
                spellCheck={false}
                required
                value={username}
                error={usernameError}
                onChange={(event) => {
                  setUsername(event.target.value);
                  if (usernameError) setUsernameError("");
                }}
              />
              <button
                className="btn-primary"
                disabled={
                  Boolean(busy) ||
                  !canChange ||
                  !candidate ||
                  candidate === user.username
                }
              >
                {busy === "username"
                  ? "Saving…"
                  : paymentRequired
                    ? "Review username change"
                    : "Save username"}
              </button>
            </form>
          </details>
          <details className="history-entry">
            <summary>Change password</summary>
            <form onSubmit={savePassword}>
              <p className="form-hint">
                After updating your password, you can choose which sessions to
                end.
              </p>
              <Field
                id="current-password"
                name="currentPassword"
                label="Current password"
                type="password"
                autoComplete="current-password"
                maxLength={128}
                required
              />
              <div className="form-grid">
                <Field
                  id="new-password"
                  name="newPassword"
                  label="New password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                />
                <Field
                  id="confirm-new-password"
                  name="confirmPassword"
                  label="Confirm new password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                />
              </div>
              {passwordError && (
                <p className="field-error" role="alert">
                  {passwordError}
                </p>
              )}
              <button className="btn-primary" disabled={Boolean(busy)}>
                {busy === "password" ? "Updating…" : "Update password"}
              </button>
            </form>
          </details>
          <SignInSessions
            passwordGrant={passwordGrant}
            dismissPasswordChange={() => setPasswordGrant(null)}
          />
          <Dialog
            show={openPurchase}
            title="Confirm username change"
            onHide={() => !busy && setConfirmPurchase(false)}
          >
            <p>
              Your new sign-in username will be <strong>@{candidate}</strong>.
            </p>
            <p>
              One-time payment <strong>{renamePrice}</strong>. This checkout is
              simulated.
            </p>
            <div className="dialog-actions">
              <button
                className="btn-secondary"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => setConfirmPurchase(false)}
              >
                Cancel
              </button>
              <button
                className="btn-primary"
                type="button"
                disabled={Boolean(busy)}
                onClick={() => saveUsername(true)}
              >
                {busy ? "Saving…" : `Confirm ${renamePrice}`}
              </button>
            </div>
          </Dialog>
        </>
      )}
    </section>
  );
}
