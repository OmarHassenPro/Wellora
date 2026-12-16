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
  // Avoid submitting an earlier target split while recalculation is pending.
  const [targetPending, setTargetPending] = useState(false);
  const { user, mutate, notify } = useApp();
  // Keep form edits separate from the profile used elsewhere in the app.
  const [profile, setProfile] = useState(user.profile);
  const [targets, setTargets] = useState(user.targets);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Coordinate profile data and any replacement photo during the same submission.
  async function save(event, manual = false) {
    event.preventDefault();
    // Wait for target balancing before validating manual edits.
    if (manual && targetPending) return;
    // Automatic targets can be calculated later, but a manual split must already be valid.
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
      // Upload first so the profile stores the resulting photo reference.
      if (file) uploaded = await savePhoto(file, "avatar", true);
      const { user: next } = await mutate("/profile/save", {
        profile: {
          ...profile,
          // Without a new upload, preserve the draft's avatar or explicit removal.
          avatar: uploaded ?? profile.avatar,
          // Manual edits turn off automatic target recalculation.
          autoTargets: manual ? false : profile.autoTargets,
        },
        // Omit target values during ordinary profile edits.
        targets: manual ? targets : undefined,
      });
      // Keep the old avatar until the replacement is saved successfully.
      if (user.profile.avatar && user.profile.avatar !== next.profile.avatar) {
        await removePhoto(user.profile.avatar).catch((error) =>
          notify(error.message),
        );
      }
      // Use the server's saved values as the next editing baseline.
      setProfile(next.profile);
      // Use the saved targets in case the server recalculated the submitted values.
      setTargets(next.targets);
      setFile(null);
      notify(manual ? "Manual targets saved." : "Profile saved.");
    } catch (error) {
      // Discard the unattached avatar if the profile save fails.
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
