import { Field } from "../shared/UI";
import KitchenPicker from "./KitchenPicker";
import { addDays, adultBirthDateLimit, today } from "../../lib/core";
const stores = ["Carrefour", "Monoprix"];
const allergyOptions = [
  "Gluten",
  "Milk",
  "Eggs",
  "Fish",
  "Peanuts",
  "Tree nuts",
  "Soy",
  "Sesame",
  "Shellfish",
];
export const initialProfile = (user) => ({
  firstName: user.firstName,
  lastName: user.lastName ?? "",
  birthDate: "",
  sex: "",
  height: "",
  weight: "",
  targetWeight: "",
  goal: "loss",
  targetDate: addDays(today(), 100),
  activity: "light",
  diet: "Balanced",
  kitchenTools: undefined,
  allergies: [],
  dislikes: "",
  budget: 120,
  stores: ["Carrefour", "Monoprix"],
  storePolicy: "multiple",
  checkinFrequency: "weekly",
  checkinDay: "Friday",
  monthlyDay: 1,
  stepGoal: 8000,
  professionalGuidance: "",
  autoTargets: true,
});
export function ProfileFields({
  section,
  profile: p,
  setProfile,
  errors = {},
}) {
  const change = (e) =>
    setProfile({
      ...p,
      [e.target.name]:
        e.target.type === "number" && e.target.value !== ""
          ? Number(e.target.value)
          : e.target.value,
    });
  const field = (label, name, type = "text", extra = {}) => (
    <Field
      label={label}
      name={name}
      id={name}
      type={type}
      value={p[name] ?? ""}
      onChange={change}
      error={errors[name]}
      {...extra}
    />
  );
  const select = (label, name, options) => (
    <Field label={label} id={name} error={errors[name]}>
      <select
        id={name}
        name={name}
        value={p[name] ?? ""}
        onChange={change}
        required
        aria-invalid={!!errors[name]}
        aria-describedby={errors[name] ? `${name}-error` : undefined}
      >
        {options.map((o) => (
          <option
            value={Array.isArray(o) ? o[0] : o}
            key={Array.isArray(o) ? o[0] : o}
          >
            {Array.isArray(o) ? o[1] : o}
          </option>
        ))}
      </select>
    </Field>
  );
  return (
    <>
      {section === 0 && (
        <>
          <div className="form-grid">
            {field("First name", "firstName", "text", {
              required: true,
              maxLength: 40,
            })}
            {field("Last name", "lastName", "text", {
              required: true,
              maxLength: 40,
            })}
            {field("Date of birth", "birthDate", "date", {
              required: true,
              max: adultBirthDateLimit(),
            })}
            {select("Sex used for energy estimates", "sex", [
              ["", "Choose an option"],
              ["female", "Female"],
              ["male", "Male"],
            ])}
            {field("Height (cm)", "height", "number", {
              min: 100,
              max: 250,
              required: true,
              step: 1,
            })}
            {field("Current weight (kg)", "weight", "number", {
              min: 35,
              max: 350,
              step: 0.1,
              required: true,
            })}
          </div>
          <p className="form-hint">
            Your measurements are private to your account. Wellora is for adults
            aged 18 and over.
          </p>
        </>
      )}
      {section === 1 && (
        <>
          <div className="goal-options">
            {[
              ["loss", "🌿", "Lose weight"],
              ["maintenance", "⚖️", "Maintain"],
              ["gain", "🌱", "Gain weight"],
              ["bulk", "💪", "Build muscle"],
            ].map(([id, e, t]) => (
              <button
                type="button"
                key={id}
                className={p.goal === id ? "selected" : ""}
                aria-pressed={p.goal === id}
                onClick={() => setProfile({ ...p, goal: id })}
              >
                <span>{e}</span>
                {t}
              </button>
            ))}
          </div>
          <div className="form-grid">
            {field("Target weight (kg)", "targetWeight", "number", {
              min: 35,
              max: 350,
              step: 0.1,
              required: true,
            })}
            {field("Target date", "targetDate", "date", {
              required: true,
            })}
          </div>
          {select("Usual activity level", "activity", [
            ["sedentary", "Mostly seated"],
            ["light", "Lightly active"],
            ["moderate", "Moderately active"],
            ["active", "Very active"],
          ])}
          <p className="form-hint">
            You can adjust your goal and target date in Settings.
          </p>
        </>
      )}
      {section === 2 && (
        <>
          {select("Eating preferences", "diet", [
            "Balanced",
            "Vegetarian",
            "Vegan",
            "Pescatarian",
          ])}
          <Field label="Food allergies">
            <div className="check-grid">
              {allergyOptions.map((a) => (
                <label className="check-label" key={a}>
                  <input
                    type="checkbox"
                    checked={p.allergies.includes(a)}
                    onChange={() =>
                      setProfile({
                        ...p,
                        allergies: p.allergies.includes(a)
                          ? p.allergies.filter((x) => x !== a)
                          : [...p.allergies, a],
                      })
                    }
                  />
                  {a}
                </label>
              ))}
            </div>
            <small>Leave unchecked if you have no known food allergies.</small>
          </Field>
          {field("Foods you dislike (optional)", "dislikes", "text", {
            placeholder: "For example: olives, mushrooms",
            maxLength: 250,
          })}
          <div className="form-grid">
            {field("Default weekly budget (TND)", "budget", "number", {
              min: 10,
              max: 5000,
              step: 0.001,
              required: true,
            })}
            {select("Shopping preference", "storePolicy", [
              ["multiple", "Compare preferred stores"],
              ["single", "One store per shopping trip"],
            ])}
          </div>
          <Field label="Preferred stores" error={errors.stores}>
            <div className="check-grid">
              {stores.map((s) => (
                <label className="check-label" key={s}>
                  <input
                    type="checkbox"
                    checked={p.stores.includes(s)}
                    onChange={() =>
                      setProfile({
                        ...p,
                        stores: p.stores.includes(s)
                          ? p.stores.filter((x) => x !== s)
                          : [...p.stores, s],
                      })
                    }
                  />
                  {s}
                </label>
              ))}
            </div>
          </Field>
        </>
      )}
      {section === 2 && (
        <>
          <KitchenPicker
            value={p.kitchenTools}
            onChange={(kitchenTools) => setProfile({ ...p, kitchenTools })}
          />
          {errors.kitchenTools && (
            <p className="field-error" role="alert">
              {errors.kitchenTools}
            </p>
          )}
        </>
      )}
      {section === 3 && (
        <>
          <div className="form-grid">
            {select("Check-in frequency", "checkinFrequency", [
              "weekly",
              "monthly",
            ])}
            {p.checkinFrequency === "weekly"
              ? select("Check-in day", "checkinDay", [
                  "Monday",
                  "Tuesday",
                  "Wednesday",
                  "Thursday",
                  "Friday",
                  "Saturday",
                  "Sunday",
                ])
              : field("Day of each month", "monthlyDay", "number", {
                  min: 1,
                  max: 28,
                })}
            {field("Daily step goal", "stepGoal", "number", {
              min: 100,
              max: 100000,
              step: 1,
              required: true,
            })}
          </div>
          <Field
            label="Professional guidance (optional)"
            id="professionalGuidance"
          >
            <textarea
              id="professionalGuidance"
              name="professionalGuidance"
              value={p.professionalGuidance}
              onChange={change}
              maxLength={1500}
              rows={3}
              placeholder="Keep advice from your dietitian or clinician here."
            />
          </Field>
          <p className="form-hint">
            Reminders appear inside Wellora when you open the app. Choose a
            rhythm you can keep.
          </p>
        </>
      )}
    </>
  );
}
