import TargetEditor from "../components/TargetEditor";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Brand, Icon } from "../components/UI";
import { ProfileFields, initialProfile } from "../components/ProfileFields";
import {
  validateProfile,
  estimateTargets,
  minimumDailyCalories,
  validateTargets,
} from "../lib/core";
const sections = [
  ["firstName", "lastName", "birthDate", "height", "weight", "sex"],
  ["targetWeight", "targetDate"],
  ["budget", "stores", "kitchenTools"],
  ["stepGoal", "monthlyDay"],
];
export default function Onboarding() {
  const [targetPending, setTargetPending] = useState(false);
  const { user, completeOnboarding } = useApp();
  const [step, setStep] = useState(0),
    [profile, setProfile] = useState(() => ({
      ...initialProfile(user || {}),
      ...user?.profile,
    })),
    [targets, setTargets] = useState({
      calories: 2200,
      protein: 138,
      carbs: 248,
      fat: 73,
    }),
    [errors, setErrors] = useState({}),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const heading = useRef(null),
    lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step)
      heading.current?.focus({ preventScroll: true });
    lastStep.current = step;
  }, [step]);
  if (!user) return <Navigate to="/" replace />;
  if (user.onboarded) return <Navigate to="/profile" replace />;
  const headings = [
    "Your profile",
    "Your goal",
    "Food & budget",
    "Steps & check-ins",
    "Daily targets",
  ];
  async function next(e) {
    e.preventDefault();
    if (targetPending) return;
    const all = validateProfile(profile);
    if (!Array.isArray(profile.kitchenTools))
      all.kitchenTools =
        "Select your kitchen appliances or choose no cooking appliances.";
    const keys = sections[step] || Object.keys(all);
    const errs = Object.fromEntries(
      Object.entries(all).filter(([k]) => keys.includes(k)),
    );
    setErrors(errs);
    setError("");
    if (Object.keys(errs).length) {
      if (step === 4)
        setStep(
          sections.findIndex((fields) => fields.some((key) => errs[key])),
        );
      return;
    }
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
    setSaving(true);
    try {
      await completeOnboarding(profile, targets);
    } catch (error) {
      setError(error.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="onboarding-page">
      <header>
        <Brand />
        <Link className="text-button" to="/profile">
          Back to profile
        </Link>
      </header>
      <div className="onboarding-layout">
        <aside>
          <h1>
            Set up <em>your Wellora.</em>
          </h1>
          <ol>
            {[
              "About you",
              "Your goal",
              "Food & budget",
              "Steps & check-ins",
              "Daily targets",
            ].map((s, i) => (
              <li
                className={i === step ? "active" : i < step ? "done" : ""}
                aria-current={i === step ? "step" : undefined}
                key={s}
              >
                <span>
                  {i < step ? <Icon name="check" size={16} /> : i + 1}
                </span>
                {s}
              </li>
            ))}
          </ol>
        </aside>
        <section className="panel onboarding-form">
          <div className="eyebrow">STEP {step + 1} OF 5</div>
          <h2 tabIndex={-1} ref={heading}>
            {headings[step]}
          </h2>
          {step === 4 && (
            <p className="muted">
              Review the estimates or enter targets from your clinician.
            </p>
          )}
          <form onSubmit={next}>
            {step < 4 ? (
              <ProfileFields
                section={step}
                profile={profile}
                setProfile={setProfile}
                errors={errors}
              />
            ) : (
              <>
                <TargetEditor
                  targets={targets}
                  profile={profile}
                  onChange={(next) => {
                    setProfile((p) => ({ ...p, autoTargets: false }));
                    setTargets(next);
                  }}
                  onBusy={setTargetPending}
                />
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
                      setProfile({
                        ...profile,
                        autoTargets: e.target.checked,
                      })
                    }
                  />
                  Update estimates after check-ins and notify me
                </label>
              </>
            )}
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
              <button
                className="btn-primary"
                type="submit"
                disabled={
                  saving ||
                  targetPending ||
                  (step === 4 &&
                    targets.calories !== "" &&
                    targets.calories < minimumDailyCalories)
                }
              >
                {saving ? "Saving…" : step === 4 ? "Finish setup" : "Continue"}
                <Icon name="arrow" size={18} />
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
