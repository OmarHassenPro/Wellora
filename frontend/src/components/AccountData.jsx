import { useState } from "react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import { downloadBlob } from "../lib/exports";
import { spreadsheetExportPriceCents } from "../data/plans";
import { Dialog, Field, Icon, WorkingStatus } from "./UI";

const spreadsheetPrice = `$${(spreadsheetExportPriceCents / 100).toFixed(2)}`;
export default function AccountData() {
  const { user, mutate, notify, deleteOwnProfile } = useApp();
  const [format, setFormat] = useState("json");
  const [dialog, setDialog] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialogError, setDialogError] = useState("");
  const canDelete = !user.demo && user.role === "user";
  const canPurchaseExport = user.simulatedCheckout && !user.demo;
  const locked = format !== "json" && !user.spreadsheetExports;

  async function exportFile() {
    const file = await api(`/account/export?format=${format}`, {
      download: true,
    });
    downloadBlob(file, `Wellora-my-data.${format}`);
    notify("Your download is ready.");
  }

  async function download() {
    setError("");
    if (locked) {
      setDialogError("");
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

  async function purchase() {
    setDialogError("");
    setBusy(true);
    let unlocked = false;
    try {
      await mutate("/billing/export/simulate", {});
      unlocked = true;
      setDialog(null);
      await exportFile();
    } catch (err) {
      (unlocked ? setError : setDialogError)(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(event) {
    event.preventDefault();
    if (busy || confirmation !== "DELETE") return;
    setDialogError("");
    setBusy(true);
    try {
      await deleteOwnProfile();
    } catch (err) {
      setDialogError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const close = () => {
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
            <strong>
              {spreadsheetPrice} <small>USD</small>
            </strong>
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
