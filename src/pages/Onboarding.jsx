import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Brand, Field, Icon } from "../components/UI";
import { ProfileFields, initialProfile } from "../components/ProfileFields";
import { validateProfile, estimateTargets, validateTargets } from "../lib/core";
export default function Onboarding() {
  const { user, completeOnboarding, logout } = useApp();
  const [step, setStep] = useState(0),
    [profile, setProfile] = useState(() => {
      try {
        return (
          JSON.parse(localStorage.getItem(`wellora-onboarding-${user?.id}`)) ||
          initialProfile(user || {})
        );
      } catch {
        return initialProfile(user || {});
      }
    }),
    [targets, setTargets] = useState({
      calories: 2200,
      protein: 138,
      carbs: 248,
      fat: 73,
    }),
    [errors, setErrors] = useState({}),
    [error, setError] = useState("");
  if (!user) return <Navigate to="/" replace />;
  if (user.onboarded) return <Navigate to="/today" replace />;
  const headings = [
    "A little about you.",
    "Where would you like to go?",
    "Good food. Your way.",
    "Find your own rhythm.",
    "Your daily starting point.",
  ];
  function changeProfile(p) {
    setProfile(p);
    try {
      localStorage.setItem(`wellora-onboarding-${user.id}`, JSON.stringify(p));
    } catch {}
  }
  function next(e) {
    e.preventDefault();
    const all = validateProfile(profile);
    if (!profile.sex) all.sex = "Choose an option for energy estimates.";
    const keys = [
      ["firstName", "lastName", "birthDate", "height", "weight", "sex"],
      ["targetWeight", "targetDate"],
      ["budget", "stores"],
      [],
      [],
    ][step];
    const errs = Object.fromEntries(
      Object.entries(all).filter(([k]) => keys.includes(k)),
    );
    setErrors(errs);
    setError("");
    if (Object.keys(errs).length) return;
    if (step === 3) setTargets(estimateTargets(profile));
    if (step < 4) {
      setStep(step + 1);
      return;
    }
    if (!validateTargets(targets)) {
      setError(
        "Use 1,200–6,000 kcal and non-negative macros. Macro energy should be within 15% of calories (protein/carbs × 4, fat × 9).",
      );
      return;
    }
    completeOnboarding(profile, targets);
    localStorage.removeItem(`wellora-onboarding-${user.id}`);
  }
  return (
    <div className="onboarding-page">
      <header>
        <Brand />
        <button className="text-button" onClick={logout}>
          Save & sign out
        </button>
      </header>
      <div className="onboarding-layout">
        <aside>
          <div className="eyebrow">A FRESH START</div>
          <h1>
            Wellness that
            <br />
            fits <em>your life.</em>
          </h1>
          <p>Let’s make Wellora feel a little more like you.</p>
          <ol>
            {[
              "About you",
              "Your goal",
              "Food & budget",
              "Your rhythm",
              "Daily targets",
            ].map((s, i) => (
              <li
                className={i === step ? "active" : i < step ? "done" : ""}
                key={s}
              >
                <span>
                  {i < step ? <Icon name="check" size={16} /> : i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
          <div className="onboard-plant" aria-hidden="true">
            🪴
          </div>
        </aside>
        <section className="panel onboarding-form">
          <div className="eyebrow">STEP {step + 1} OF 5</div>
          <h2>{headings[step]}</h2>
          <p className="muted">
            {step === 4
              ? "These estimates are editable. Use your professional’s targets if you have them."
              : "A few details to help you build habits that fit."}
          </p>
          <form onSubmit={next}>
            {step < 4 ? (
              <ProfileFields
                section={step}
                profile={profile}
                setProfile={changeProfile}
                errors={errors}
              />
            ) : (
              <>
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
                      name={key}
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
                <div className="note-box">
                  <Icon name="info" />
                  <span>
                    Starting estimates use your age, height, weight and usual
                    activity. They aren’t medical advice and may not suit
                    pregnancy, breastfeeding or medical conditions. You can
                    enter targets provided by your clinician.
                  </span>
                </div>
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={profile.autoTargets}
                    onChange={(e) =>
                      changeProfile({
                        ...profile,
                        autoTargets: e.target.checked,
                      })
                    }
                  />
                  Update estimates after check-ins and notify me
                </label>
              </>
            )}
            {errors.sex && <p className="form-error">{errors.sex}</p>}
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="onboard-actions">
              {step > 0 && (
                <button
                  type="button"
                  className="btn-soft"
                  onClick={() => {
                    setStep(step - 1);
                    setErrors({});
                  }}
                >
                  Back
                </button>
              )}
              <span className="muted">Your progress is saved</span>
              <button className="btn-primary" type="submit">
                {step === 4 ? "Meet your Wellora" : "Continue"}
                <Icon name="arrow" size={18} />
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
