import { useState } from "react";
import { useApp } from "../../context/AppContext";
import { api } from "../../lib/api";
import { downloadBlob } from "../../lib/exports";
import { billingPrice, spreadsheetExportMillimes } from "../../data/plans";
import { Dialog, Field, Icon, WorkingStatus } from "../shared/UI";

// Format the export price using the same currency rules as membership checkout.
const spreadsheetPrice = billingPrice(spreadsheetExportMillimes);
export default function AccountData() {
  const { user, mutate, notify, deleteOwnProfile } = useApp();
  const [format, setFormat] = useState("json");
  const [dialog, setDialog] = useState(null);
  // Keep destructive confirmation separate from form data.
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Dialog errors must stay visible above the page.
  const [dialogError, setDialogError] = useState("");
  // Limit account deletion to personal member accounts.
  const canDelete = !user.demo && user.role === "user";
  // Shared demo accounts cannot unlock spreadsheet downloads here.
  const canPurchaseExport = user.simulatedCheckout && !user.demo;
  // JSON remains available without the spreadsheet unlock.
  const locked = format !== "json" && !user.spreadsheetExports;

  // Request a file response because the normal API path decodes JSON.
  async function exportFile() {
    // Request a file so spreadsheet bytes bypass JSON parsing.
    const file = await api(`/account/export?format=${format}`, {
      download: true,
    });
    // Match the download extension to the selected export format.
    downloadBlob(file, `Wellora-my-data.${format}`);
    notify("Your download is ready.");
  }

  async function download() {
    setError("");
    // Resolve spreadsheet access before requesting a file.
    if (locked) {
      setDialogError("");
      // Defer the file request until access is resolved.
      setDialog("checkout");
      return;
    }
    setBusy(true);
    try {
      await exportFile();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Keep export purchases separate from changing the member's subscription.
  async function purchase() {
    // Clear any failed attempt before retrying checkout.
    setDialogError("");
    setBusy(true);
    // Track checkout success separately from file delivery.
    let unlocked = false;
    try {
      await mutate("/billing/export/simulate", {});
      unlocked = true;
      setDialog(null);
      // Continue the original download once access is granted.
      await exportFile();
    } catch (err) {
      // After checkout closes, show download errors on the page.
      (unlocked ? setError : setDialogError)(err.message);
    } finally {
      setBusy(false);
    }
  }

  // Account deletion is independent of the currently selected export format.
  async function remove(event) {
    event.preventDefault();
    // Require an exact confirmation before deleting the account.
    if (busy || confirmation !== "DELETE") return;
    setDialogError("");
    setBusy(true);
    try {
      // Let shared account state handle sign-out after deletion.
      await deleteOwnProfile();
    } catch (err) {
      // Keep a failed confirmation visible inside the dialog that requested it.
      setDialogError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const close = () => {
    // Keep the active dialog mounted during account changes.
    if (!busy) setDialog(null);
  };
  return (
    <section className="panel" aria-labelledby="account-data-heading">
      <h2 id="account-data-heading">Account data</h2>
      <p>
        Download your records and photos as free JSON. CSV and Excel include
        photo details.
      </p>
      <Field label="Export format" id="account-export-format">
        <select
          id="account-export-format"
          value={format}
          onChange={(e) => setFormat(e.target.value)}
          // Prevent a second action during a pending request.
          disabled={busy}
        >
          <option value="json">JSON · full copy with photos</option>
          <option value="csv">CSV · spreadsheet</option>
          <option value="xlsx">Excel · workbook</option>
        </select>
      </Field>
      {locked && (
        <p className="form-hint">
          Spreadsheet exports are included with Pro or a one-time{" "}
          {spreadsheetPrice} payment.
        </p>
      )}
      <div className="action-row">
        <button
          className="btn-primary"
          type="button"
          disabled={busy}
          onClick={download}
        >
          <Icon name="download" size={16} />{" "}
          {locked ? "Unlock spreadsheet exports" : "Download my data"}
        </button>
        {canDelete && (
          <button
            className="btn-danger-soft"
            type="button"
            disabled={busy}
            onClick={() => {
              // Clear the previous confirmation before another attempt.
              setConfirmation("");
              setDialogError("");
              setDialog("delete");
            }}
          >
            Delete account
          </button>
        )}
      </div>
      {busy && !dialog && (
        <WorkingStatus>Preparing your download…</WorkingStatus>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {dialog === "checkout" && (
        <Dialog show onHide={close} title="Spreadsheet exports">
          <div className="membership-order">
            <span>
              CSV and Excel exports <small>One-time unlock</small>
            </span>
            <strong>{spreadsheetPrice}</strong>
          </div>
          {canPurchaseExport ? (
            <p className="checkout-mode">Demo checkout</p>
          ) : (
            <p className="form-hint">
              Checkout is unavailable. You can still download your complete JSON
              export.
            </p>
          )}
          {dialogError && (
            <p role="alert" className="form-error">
              {dialogError}
            </p>
          )}
          <div className="dialog-actions">
            <button
              className="btn-soft"
              type="button"
              onClick={close}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              className="btn-primary"
              type="button"
              onClick={purchase}
              disabled={busy || !canPurchaseExport}
            >
              {busy ? "Unlocking…" : "Unlock exports"}
            </button>
          </div>
        </Dialog>
      )}
      {dialog === "delete" && (
        <Dialog show onHide={close} title="Delete your Wellora account?">
          <p>
            Your profile, journal, coach history and private photos will be
            permanently deleted. Download your data first if you want to keep a
            copy.
          </p>
          <form onSubmit={remove}>
            <Field
              label="Type DELETE to confirm"
              name="confirm-account-deletion"
              // Require the current typed value rather than a saved flag.
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              autoComplete="off"
              disabled={busy}
            />
            {dialogError && (
              <p role="alert" className="form-error">
                {dialogError}
              </p>
            )}
            <div className="dialog-actions">
              <button
                className="btn-soft"
                type="button"
                onClick={close}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                className="btn-danger-soft"
                type="submit"
                disabled={busy || confirmation !== "DELETE"}
              >
                {busy ? "Deleting account…" : "Permanently delete account"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
