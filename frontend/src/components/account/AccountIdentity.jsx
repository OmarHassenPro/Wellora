import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { billingPrice } from "../../data/plans";
import { usernameHint, usernamePattern } from "../../lib/username";
import { Dialog, Field } from "../shared/UI";
import SignInSessions from "./SignInSessions";

// Use the same date format for rename eligibility.
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "long",
  timeStyle: "short",
  timeZone: "Africa/Tunis",
});

export default function AccountIdentity() {
  const { user, mutate, changePassword, notify } = useApp();
  const [username, setUsername] = useState("");
  // Keep rename feedback independent of password errors.
  const [usernameError, setUsernameError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  // Pass the temporary authorization from a password change to the session controls.
  const [passwordGrant, setPasswordGrant] = useState(null);
  // One pending action locks both account forms.
  const [busy, setBusy] = useState("");
  const [confirmPurchase, setConfirmPurchase] = useState(false);
  // Older account responses may omit rename pricing.
  const { priceMillimes = 0, nextFreeAt } = user.usernameChange ?? {};
  // The account response determines whether this rename requires payment.
  const paymentRequired = priceMillimes > 0;
  // Display the amount returned by the account policy.
  const renamePrice = billingPrice(priceMillimes);
  // Match the server's username normalization before submitting.
  const candidate = username.trim().toLowerCase();
  const canChange = !paymentRequired || user.simulatedCheckout;
  const openPurchase =
    // Show checkout only when this rename needs a payment.
    confirmPurchase && paymentRequired && user.simulatedCheckout;

  // Use the same submission path for free and confirmed changes.
  async function saveUsername(purchaseApproved) {
    // Track which credential is being changed so the correct control shows progress.
    setBusy("username");
    setUsernameError("");
    try {
      const { user: updated } = await mutate("/auth/change-username", {
        username: candidate,
        // Pass explicit approval separately from the requested name.
        confirmPurchase: purchaseApproved,
      });
      // Clear the draft only after the server accepts it.
      setUsername("");
      setConfirmPurchase(false);
      notify(`Username changed to @${updated.username}.`);
    } catch (error) {
      // Do not reuse purchase approval after a failed attempt.
      setConfirmPurchase(false);
      setUsernameError(error.message);
    } finally {
      setBusy("");
    }
  }

  // Decide whether to open checkout before submitting the rename.
  function requestUsernameChange(event) {
    event.preventDefault();
    // Skip a rename when normalization leaves the username unchanged.
    if (busy || !canChange || !candidate || candidate === user.username) return;
    setUsernameError("");
    // Check the shared username rules before opening checkout.
    if (!usernamePattern.test(candidate)) {
      setUsernameError(usernameHint);
      return;
    }
    // Only paid renames need a separate confirmation.
    if (paymentRequired) setConfirmPurchase(true);
    else void saveUsername(false);
  }

  // Handle password changes independently of unsaved username edits.
  async function savePassword(event) {
    event.preventDefault();
    // Avoid overlapping password and username updates to the same account.
    if (busy) return;
    setPasswordError("");
    const form = event.currentTarget;
    // Read password fields at submit time instead of storing each keystroke.
    const values = new FormData(form);
    const newPassword = values.get("newPassword");
    // Catch mismatched entries before submitting the password.
    if (newPassword !== values.get("confirmPassword")) {
      setPasswordError("The new passwords don’t match.");
      return;
    }
    // The busy value identifies which form started the request.
    setBusy("password");
    try {
      // Request session controls as part of the password change.
      const { signOutGrant } = await changePassword({
        currentPassword: values.get("currentPassword"),
        newPassword,
      });
      // Clear both passwords before showing the session choices.
      form.reset();
      // Keep the temporary grant for the sign-out decision.
      setPasswordGrant(signOutGrant);
    } catch (error) {
      setPasswordError(error.message);
    } finally {
      // Release the shared form lock on either outcome.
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
