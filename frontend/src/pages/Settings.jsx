import { Navigate, useLocation } from "react-router-dom";
import { PageHeading } from "../components/UI";
import AccountData from "../components/AccountData";
import ThemeControl from "../components/ThemeControl";

export default function Settings() {
  const { hash, state } = useLocation();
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
