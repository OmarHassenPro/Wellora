import { Navigate, useLocation } from "react-router-dom";
import { PageHeading } from "../components/shared/UI";
import AccountData from "../components/account/AccountData";
import ThemeControl from "../components/shared/ThemeControl";

// This route keeps appearance and data controls independent of the plan page.
export default function Settings() {
  const { hash, state } = useLocation();
  // Preserve the return destination for older membership links.
  if (hash === "#membership")
    return <Navigate to="/my-plan" state={state} replace />;
  return (
    <>
      <PageHeading
        title="Settings"
        eyebrow="ACCOUNT"
        description="Choose your appearance and manage your account data."
      />
      <div className="settings-content">
        <section className="panel">
          <h2>Appearance</h2>
          <p>Use your device appearance or choose a theme.</p>
          <ThemeControl inline />
        </section>
        <AccountData />
      </div>
    </>
  );
}
