import TargetEditor from "../components/TargetEditor";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Field, Icon, PageHeading, Photo, Pill } from "../components/UI";
import { ProfileFields } from "../components/ProfileFields";
import PhotoField from "../components/PhotoField";
import Membership from "../components/Membership";
import AccountData from "../components/AccountData";
import ThemeControl from "../components/ThemeControl";
import { removePhoto, savePhoto } from "../lib/photos";
import { minimumDailyCalories, validateTargets } from "../lib/core";

const checklist = [
  "Personal details and date of birth",
  "Weight goal and usual activity",
  "Diet, allergies, weekly budget and stores",
  "Step goal and check-in schedule",
  "Daily calorie and macronutrient targets",
];

export default function Settings({ profileFirst = false }) {
  const { hash } = useLocation();
  const [targetPending, setTargetPending] = useState(false);
  const { user, mutate, notify, logout } = useApp();
  const [profile, setProfile] = useState(user.profile);
  const [targets, setTargets] = useState(user.targets);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event, manual = false) {
    event.preventDefault();
    if (manual && targetPending) return;
    if (manual && !validateTargets(targets)) {
      setError(
        "Use consistent targets from 1,200 to 6,000 kcal. The energy from your macros should be within 15% of the calorie target.",
      );
      return;
    }
    let uploaded;
    setBusy(true);
    setError("");
    try {
      if (file) uploaded = await savePhoto(file, "avatar", true);
      const { user: next } = await mutate("/profile/save", {
        profile: {
          ...profile,
          avatar: uploaded ?? profile.avatar,
          autoTargets: manual ? false : profile.autoTargets,
        },
        targets: manual ? targets : undefined,
      });
      if (user.profile.avatar && user.profile.avatar !== next.profile.avatar) {
        await removePhoto(user.profile.avatar).catch((error) =>
          notify(error.message),
        );
      }
      setProfile(next.profile);
      setTargets(next.targets);
      setFile(null);
      notify(manual ? "Manual targets saved." : "Profile saved.");
    } catch (error) {
      if (uploaded) await removePhoto(uploaded).catch(() => {});
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title={profileFirst ? "Profile" : "Settings"}
        description="Manage your account, daily targets, and preferences."
      />
      <div className="settings-layout">
        <aside className="panel settings-profile">
          <div className="settings-avatar">
            <Photo
              id={user.profile?.avatar}
              alt="Profile photo"
              eager
              fallback={user.firstName.slice(0, 1) + user.lastName.slice(0, 1)}
            />
          </div>
          <h2>
            {user.firstName} {user.lastName}
          </h2>
          <p className="muted">
            @{user.username}
            <br />
            {user.email}
          </p>
          <Pill>
            {user.demo
              ? "Shared classroom account"
              : user.role === "admin"
                ? "Administrator"
                : "Wellora member"}
          </Pill>
          <nav className="settings-links" aria-label="Account settings">
            <Link
              to="/profile"
              aria-current={profileFirst ? "page" : undefined}
            >
              <Icon name="users" size={17} />
              Profile
            </Link>
            <Link
              to="/settings"
              aria-current={!profileFirst && !hash ? "page" : undefined}
            >
              <Icon name="settings" size={17} />
              Settings
            </Link>
            <Link
              to="/settings#membership"
              aria-current={hash === "#membership" ? "location" : undefined}
            >
              <Icon name="wallet" size={17} />
              My plan{" "}
              <small>{user.membership?.tier === "pro" ? "Pro" : "Free"}</small>
            </Link>
            {user.role !== "admin" && (
              <Link to="/coach">
                <Icon name="spark" size={17} />
                Coach
              </Link>
            )}
          </nav>
          <button className="btn-soft" onClick={logout}>
            <Icon name="logout" size={16} /> Sign out
          </button>
        </aside>
        <div className="settings-content">
          {!profileFirst && <Membership />}
          {!user.onboarded && (
            <section className="panel" id="profile">
              <h2>Finish setup</h2>
              <p>
                Complete these details to personalise meal plans and progress
                check-ins.
              </p>
              <ul className="setup-checklist">
                {checklist.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <Link to="/onboarding" className="btn-primary">
                Finish setup <Icon name="arrow" size={16} />
              </Link>
            </section>
          )}
          {profile && (
            <section className="panel" id="profile">
              <h2>Profile and preferences</h2>
              <form onSubmit={save}>
                {!user.demo && (
                  <PhotoField
                    name="avatar"
                    label="Profile photo"
                    file={file}
                    onChange={setFile}
                    crop
                    existing={profile.avatar}
                    onRemove={() => {
                      setFile(null);
                      setProfile({ ...profile, avatar: null });
                    }}
                  />
                )}
                {[
                  "Personal details",
                  "Weight and goal",
                  "Food and budget",
                  "Steps and check-ins",
                ].map((section, index) => (
                  <details
                    className="history-entry"
                    key={section}
                    open={profileFirst && index === 0 ? true : undefined}
                  >
                    <summary>{section}</summary>
                    <ProfileFields
                      section={index}
                      profile={profile}
                      setProfile={setProfile}
                    />
                    {index === 1 && (
                      <Field
                        label="Starting weight (kg)"
                        name="starting-weight"
                        type="number"
                        min="35"
                        max="350"
                        step=".1"
                        value={profile.startingWeight}
                        onChange={(event) =>
                          setProfile({
                            ...profile,
                            startingWeight: Number(event.target.value),
                          })
                        }
                      />
                    )}
                  </details>
                ))}
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={Boolean(profile.autoTargets)}
                    onChange={(event) =>
                      setProfile({
                        ...profile,
                        autoTargets: event.target.checked,
                      })
                    }
                  />{" "}
                  Recalculate estimates after a check-in
                </label>
                <button className="btn-primary" disabled={busy}>
                  Save profile
                </button>
              </form>
            </section>
          )}
          {targets && (
            <section className="panel" id="targets">
              <h2>Daily targets</h2>
              <p className="muted">
                Starting targets use age, height, weight, usual activity and
                your selected goal. You can enter your own or use
                clinician-provided targets.
              </p>
              <form onSubmit={(event) => save(event, true)}>
                <TargetEditor
                  targets={targets}
                  profile={profile}
                  onChange={setTargets}
                  onBusy={setTargetPending}
                  prefix="target-"
                />
                <p className="form-hint">
                  A manual override pauses automatic estimates. Review and
                  confirm upcoming changes in the meal planner.
                </p>
                <button
                  className="btn-primary"
                  disabled={
                    busy ||
                    targetPending ||
                    (targets.calories !== "" &&
                      targets.calories < minimumDailyCalories)
                  }
                >
                  Save daily targets
                </button>
              </form>
            </section>
          )}
          {error && (
            <p role="alert" className="alert-banner">
              {error}
            </p>
          )}
          <section className="panel">
            <h2>Appearance</h2>
            <p>Use your device appearance or choose a theme.</p>
            <ThemeControl inline />
          </section>
          <AccountData />
        </div>
      </div>
    </>
  );
}
