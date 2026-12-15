import TargetEditor from "../components/profile/TargetEditor";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Field, Icon, PageHeading } from "../components/shared/UI";
import { ProfileFields } from "../components/profile/ProfileFields";
import PhotoField from "../components/shared/PhotoField";
import AccountIdentity from "../components/account/AccountIdentity";
import { removePhoto, savePhoto } from "../lib/photos";
import { minimumDailyCalories, validateTargets } from "../lib/core";

const checklist = [
  "Personal details and date of birth",
  "Weight goal and usual activity",
  "Diet, allergies, weekly budget and stores",
  "Step goal and check-in schedule",
  "Daily calorie and macronutrient targets",
];

export default function Profile() {
  const [targetPending, setTargetPending] = useState(false);
  const { user, mutate, notify } = useApp();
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
        title="Profile"
        eyebrow="ACCOUNT"
        description="Edit your personal details, food preferences and daily targets."
      />
      <div className="settings-content">
        <AccountIdentity />
        {!user.onboarded && (
          <section className="panel" id="profile-setup">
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
                  open={index === 0 ? true : undefined}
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
              Starting targets use age, height, weight, usual activity and your
              selected goal. You can enter your own or use clinician-provided
              targets.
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
                A manual override pauses automatic estimates. Review and confirm
                upcoming changes in the meal planner.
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
      </div>
    </>
  );
}
