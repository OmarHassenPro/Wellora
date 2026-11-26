import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  Confirm,
  Field,
  Icon,
  PageHeading,
  Photo,
  Pill,
} from "../components/UI";
import { ProfileFields } from "../components/ProfileFields";
import PhotoField from "../components/PhotoField";
import Membership from "../components/Membership";
import ThemeControl from "../components/ThemeControl";
import { downloadJSON } from "../lib/exports";
import { removePhoto, savePhoto } from "../lib/photos";
import { validateTargets } from "../lib/core";

const checklist = [
  "Personal details and date of birth",
  "Weight goal and usual activity",
  "Diet, allergies, weekly budget and stores",
  "Step goal and check-in schedule",
  "Daily calorie and macronutrient targets",
];

export default function Settings({ profileFirst = false }) {
  const { user, mutate, notify, deleteOwnProfile, logout } = useApp();
  const [profile, setProfile] = useState(user.profile);
  const [targets, setTargets] = useState(user.targets);
  const [file, setFile] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event, manual = false) {
    event.preventDefault();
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
          <div className="settings-links">
            <Link to="/profile">Profile</Link>
            <Link to="/settings">Settings</Link>
            {user.role !== "admin" && <Link to="/coach">Coach</Link>}
          </div>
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
                <div className="form-grid">
                  {[
                    ["calories", "Calories (kcal)"],
                    ["protein", "Protein (g)"],
                    ["carbs", "Carbohydrates (g)"],
                    ["fat", "Fat (g)"],
                  ].map(([key, label]) => (
                    <Field
                      key={key}
                      label={label}
                      name={`target-${key}`}
                      type="number"
                      min={key === "calories" ? 1200 : 0}
                      max={key === "calories" ? 6000 : 1000}
                      value={targets[key]}
                      onChange={(event) =>
                        setTargets({
                          ...targets,
                          [key]: Number(event.target.value),
                        })
                      }
                      required
                    />
                  ))}
                </div>
                <p className="form-hint">
                  A manual override pauses automatic estimates. Review and
                  confirm upcoming changes in the meal planner.
                </p>
                <button className="btn-primary" disabled={busy}>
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
            <ThemeControl />
          </section>
          <section className="panel">
            <h2>Account data</h2>
            <div className="action-row">
              <button
                className="btn-soft"
                onClick={() => downloadJSON(user, "Wellora-my-data.json")}
              >
                <Icon name="download" size={16} /> Export records as JSON
              </button>
              {!user.demo && user.role !== "admin" && (
                <button
                  className="btn-danger-soft"
                  onClick={() => setDeleteOpen(true)}
                >
                  Delete account
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
      <Confirm
        show={deleteOpen}
        onHide={() => setDeleteOpen(false)}
        title="Delete your Wellora account?"
        text="Your account, sessions, records and private photos will be deleted."
        button="Delete account"
        onConfirm={async () => {
          try {
            await deleteOwnProfile();
          } catch (error) {
            setError(error.message);
          }
        }}
      />
    </>
  );
}
