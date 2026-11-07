import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Field,
  Intro,
  Photo,
  Confirm,
} from "../components/UI";
import { ProfileFields } from "../components/ProfileFields";
import {
  validateProfile,
  validateTargets,
  estimateTargets,
  profileSnapshot,
  nutrients,
  toMillimes,
  today,
  uid,
} from "../lib/core";
import { listFromPlan, reviseTargetPlan } from "../lib/plans";
import { savePhoto, removePhoto } from "../lib/photos";
import { downloadJSON } from "../lib/exports";
export default function Settings() {
  const navigate = useNavigate();
  const {
    user,
    db,
    theme,
    setTheme,
    updateUser,
    notify,
    resetDemo,
    deleteOwnProfile,
    logout,
  } = useApp();
  const [profile, setProfile] = useState(user.profile),
    [targets, setTargets] = useState(user.targets),
    [errors, setErrors] = useState({}),
    [error, setError] = useState(""),
    [intro, setIntro] = useState(false),
    [reset, setReset] = useState(false),
    [deleteOpen, setDeleteOpen] = useState(false);
  const closeIntro = useCallback(() => setIntro(false), []);
  function saveProfile(e) {
    e.preventDefault();
    const err = validateProfile(profile);
    setErrors(err);
    if (Object.keys(err).length) {
      setError("Review the highlighted profile fields before saving.");
      return;
    }
    setError("");
    const goalChanged =
      profile.goal !== user.profile.goal ||
      profile.targetWeight !== user.profile.targetWeight ||
      profile.targetDate !== user.profile.targetDate;
    const newTargets = profile.autoTargets
      ? estimateTargets(profile)
      : user.targets;
    updateUser((u) => {
      const revised = reviseTargetPlan(
        {
          ...u,
          firstName: profile.firstName,
          lastName: profile.lastName,
          profile,
          targets: newTargets,
          goalHistory: goalChanged
            ? [
                ...u.goalHistory,
                { id: uid(), date: today(), ...profileSnapshot(profile) },
              ]
            : u.goalHistory,
          targetHistory: nutrients.some(
            (key) => newTargets[key] !== u.targets[key],
          )
            ? [
                {
                  id: uid(),
                  date: today(),
                  reason: "Profile updated",
                  before: u.targets,
                  after: newTargets,
                },
                ...u.targetHistory,
              ]
            : u.targetHistory,
          notifications: [
            {
              id: uid(),
              title: "Your profile is up to date",
              text: profile.autoTargets
                ? `Your daily estimate is ${newTargets.calories} kcal. Review it any time.`
                : "Your preferences have been saved. Existing plans retain their history.",
              date: today(),
              read: false,
            },
            ...u.notifications,
          ],
        },
        db,
        u.targets,
      );
      const shopping = revised.shopping;
      if (!shopping) return revised;
      const storesChanged =
        profile.storePolicy !== u.profile.storePolicy ||
        profile.stores.join("|") !== u.profile.stores.join("|");
      const budgetChanged = Number(profile.budget) !== Number(u.profile.budget);
      if (!storesChanged && !budgetChanged) return revised;
      const list = storesChanged
        ? listFromPlan(
            revised,
            db,
            shopping.week,
            profile.stores,
            profile.storePolicy,
          )
        : shopping;
      return {
        ...revised,
        shopping: {
          ...list,
          budget: budgetChanged ? toMillimes(profile.budget) : list.budget,
        },
        shoppingHistory:
          revised.shoppingHistory !== u.shoppingHistory
            ? revised.shoppingHistory
            : [u.shopping, ...(u.shoppingHistory || [])]
                .filter(Boolean)
                .slice(0, 15),
      };
    });
    setTargets(newTargets);
    notify("Your profile and preferences are saved.");
  }
  async function avatar(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const id = `avatar-${user.id}-${uid()}`;
      await savePhoto(file, id);
      if (profile.avatar) await removePhoto(profile.avatar);
      setProfile({ ...profile, avatar: id });
      updateUser((u) => ({ ...u, profile: { ...u.profile, avatar: id } }));
      notify("Profile photo updated.");
    } catch (err) {
      notify(err.message);
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="Account"
        title="Settings"
        description="Manage your profile, daily targets and appearance."
      />
      {intro && <Intro onClose={closeIntro} />}
      <div className="settings-layout">
        <aside className="panel settings-summary">
          <div className="settings-avatar">
            {user.profile?.avatar ? (
              <Photo id={user.profile.avatar} alt="Your profile" />
            ) : (
              user.firstName[0] + user.lastName[0]
            )}
          </div>
          <h2>
            {user.firstName} {user.lastName}
          </h2>
          <p>{user.email}</p>
          <span className="pill">
            {user.role === "admin" ? "Administrator" : "Wellora member"} · Demo
          </span>
          <div className="settings-links">
            <button
              className="text-button"
              onClick={() =>
                document
                  .getElementById("appearance")
                  ?.scrollIntoView()
              }
            >
              Appearance
            </button>
            {profile && (
              <>
                <button
                  className="text-button"
                  onClick={() =>
                    document
                      .getElementById("profile")
                      ?.scrollIntoView()
                  }
                >
                  Profile & preferences
                </button>
                <button
                  className="text-button"
                  onClick={() =>
                    document
                      .getElementById("targets")
                      ?.scrollIntoView()
                  }
                >
                  Daily targets
                </button>
              </>
            )}
            <button
              className="text-button"
              onClick={() =>
                document
                  .getElementById("demo-settings")
                  ?.scrollIntoView()
              }
            >
              Demo & data
            </button>
          </div>
          <button className="btn-soft full-width" onClick={logout}>
            <Icon name="logout" size={17} />
            Sign out
          </button>
        </aside>
        <div className="settings-content">
          <section className="panel" id="appearance">
            <h2>Appearance</h2>
            <p className="muted">
              Use your device appearance or choose a theme.
            </p>
            <div className="theme-options">
              {[
                ["light", "sun", "Light"],
                ["dark", "moon", "Dark"],
                ["system", "settings", "System"],
              ].map(([v, icon, t]) => (
                <button
                  className={theme === v ? "selected" : ""}
                  key={v}
                  onClick={() => setTheme(v)}
                  aria-pressed={theme === v}
                >
                  <Icon name={icon} />
                  {t}
                </button>
              ))}
            </div>
            <button className="text-button" onClick={() => setIntro(true)}>
              Replay the Wellora introduction <Icon name="arrow" size={15} />
            </button>
          </section>
          {profile && (
            <>
              <section className="panel" id="profile">
                <h2>Your profile & preferences</h2>
                <form onSubmit={saveProfile}>
                  <Field
                    label="Profile photo (up to 5 MB)"
                    name="avatar"
                    type="file"
                    accept="image/*"
                    onChange={avatar}
                  />
                  {profile.avatar && (
                    <button
                      className="text-button"
                      type="button"
                      onClick={async () => {
                        await removePhoto(profile.avatar);
                        setProfile({ ...profile, avatar: null });
                        updateUser((u) => ({
                          ...u,
                          profile: { ...u.profile, avatar: null },
                        }));
                        notify("Profile photo removed.");
                      }}
                    >
                      Remove profile photo
                    </button>
                  )}
                  {[
                    "About you",
                    "Your goal",
                    "Food & shopping",
                    "Steps & check-ins",
                  ].map((title, i) => (
                    <details
                      className="profile-section"
                      key={title}
                      open={i === 0 || Object.keys(errors).length > 0}
                    >
                      <summary>{title}</summary>
                      <ProfileFields
                        section={i}
                        profile={profile}
                        setProfile={setProfile}
                        errors={errors}
                      />
                    </details>
                  ))}
                  <label className="check-label">
                    <input
                      type="checkbox"
                      checked={!!profile.autoTargets}
                      onChange={(e) =>
                        setProfile({
                          ...profile,
                          autoTargets: e.target.checked,
                        })
                      }
                    />
                    Update my estimated targets after weigh-ins and profile
                    changes
                  </label>
                  {error && (
                    <p className="form-error" role="alert">
                      {error}
                    </p>
                  )}
                  <button type="submit" className="btn-primary">
                    Save profile <Icon name="check" size={17} />
                  </button>
                </form>
              </section>
              <section className="panel" id="targets">
                <h2>Your daily targets</h2>
                <p className="muted">
                  Use your professional’s guidance or adjust your starting
                  estimates.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!validateTargets(targets)) {
                      notify(
                        "Check your targets: 1,200–6,000 kcal; macro energy must be within 15% of calories.",
                      );
                      return;
                    }
                    updateUser((u) =>
                      reviseTargetPlan(
                        {
                          ...u,
                          targets,
                          profile: { ...u.profile, autoTargets: false },
                          targetHistory: [
                            {
                              id: uid(),
                              date: today(),
                              reason: "Manual target override",
                              before: u.targets,
                              after: targets,
                            },
                            ...u.targetHistory,
                          ],
                          notifications: [
                            {
                              id: uid(),
                              title: "Your targets have changed",
                              text: `Your daily target is ${targets.calories} kcal. Portions for planned, unlogged meals adjust in proportion to the calorie change.`,
                              date: today(),
                              read: false,
                            },
                            ...u.notifications,
                          ],
                        },
                        db,
                        u.targets,
                      ),
                    );
                    setProfile({ ...profile, autoTargets: false });
                    notify(
                      "Manual targets saved. Automatic target updates are paused.",
                    );
                  }}
                >
                  <div className="form-grid">
                    {[
                      ["calories", "Calories (kcal)"],
                      ["protein", "Protein (g)"],
                      ["carbs", "Carbohydrates (g)"],
                      ["fat", "Fats (g)"],
                    ].map(([key, label]) => (
                      <Field
                        key={key}
                        label={label}
                        name={`target-${key}`}
                        type="number"
                        min={key === "calories" ? 1200 : 0}
                        max={key === "calories" ? 6000 : 1000}
                        value={targets[key]}
                        onChange={(e) =>
                          setTargets({
                            ...targets,
                            [key]: Number(e.target.value),
                          })
                        }
                        required
                      />
                    ))}
                  </div>
                  <p className="form-hint">
                    Manual targets pause automatic adjustments. Today's unlogged
                    meals and future portions scale with your calorie target.
                    Review individual macros in the planner.
                  </p>
                  <button className="btn-primary" type="submit">
                    Save daily targets
                  </button>
                </form>
              </section>
            </>
          )}
          <section className="panel" id="demo-settings">
            <h2>Your demo & your data</h2>
            <p className="muted">
              Profiles are stored in this browser. This frontend does not
              provide secure authentication or cloud synchronization.
            </p>
            <div className="settings-data-row">
              <div>
                <strong>Take your records with you</strong>
                <p>
                  Export your profile and logs as JSON. Photo files remain on
                  this browser.
                </p>
              </div>
              <button
                className="btn-soft"
                onClick={() => downloadJSON(user, "Wellora-my-data.json")}
              >
                <Icon name="download" size={17} />
                Export data
              </button>
            </div>
            {(user.id === "demo" || user.role === "admin") && (
              <div className="settings-data-row">
                <div>
                  <strong>Reset the sample member</strong>
                  <p>
                    Restore Amine’s demo journey. Other profiles and catalogue
                    edits are kept.
                  </p>
                </div>
                <button className="btn-soft" onClick={() => setReset(true)}>
                  Reset sample
                </button>
              </div>
            )}
            {user.id !== "admin" && user.id !== "demo" && (
              <div className="settings-data-row">
                <div>
                  <strong>Delete this local profile</strong>
                  <p>Remove this account’s local records and photos.</p>
                </div>
                <button
                  className="btn-danger-soft"
                  onClick={() => setDeleteOpen(true)}
                >
                  Delete profile
                </button>
              </div>
            )}
            <p className="form-hint">
              Recipe nutrition and retailer prices are educational examples.
              Real store data, backend accounts and AI planning will be added
              separately.
            </p>
          </section>
        </div>
      </div>
      <Confirm
        show={reset}
        onHide={() => setReset(false)}
        title="Start the sample journey again?"
        text="This resets the fictional sample member’s logs, pantry, progress and shopping list."
        button="Reset sample"
        onConfirm={() => {
          resetDemo();
          if (user.id === "demo") navigate("/today");
        }}
      />
      <Confirm
        show={deleteOpen}
        onHide={() => setDeleteOpen(false)}
        title="Delete this demo profile?"
        text="Your local profile, logs and associated photos will be removed from this browser."
        button="Delete profile"
        onConfirm={async () => {
          await Promise.all(
            [user.profile?.avatar, ...user.progress.map((p) => p.photo)]
              .filter(Boolean)
              .map(removePhoto),
          );
          deleteOwnProfile();
          logout();
        }}
      />
    </>
  );
}
