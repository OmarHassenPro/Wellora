import MealSkipButton from "../components/planner/MealSkipButton";
import IngredientEmoji from "../components/shared/IngredientEmoji";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import PlannerTools from "../components/planner/PlannerTools";
import WeekPlanPreview from "../components/planner/WeekPlanPreview";
import WeekRepair from "../components/planner/WeekRepair";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Pill,
  Empty,
  Dialog,
  Confirm,
  Field,
  PandaMessage,
  WorkingStatus,
} from "../components/shared/UI";
import { RecipeDetails, LogRecipeDialog } from "../components/recipes/RecipeDetails";
import RecipeFlag from "../components/recipes/RecipeFlag";
import RecipeArtwork from "../components/recipes/RecipeArtwork";
import {
  today,
  weekStart,
  addDays,
  niceDate,
  recipeNutrition,
  isSafeRecipe,
  round,
  money,
  toMillimes,
} from "../lib/core";
import { api, post } from "../lib/api";
const slots = ["Breakfast", "Lunch", "Dinner", "Snack"];

function plannerError(error) {
  if (error.details?.shortfall)
    return `The lowest estimate found was ${money(error.details.knownCost)}. Increase your weekly budget or try different meals.`;
  const missing = error.details?.missing;
  return Array.isArray(missing) && missing.length
    ? `${error.message} Check the prices for ${missing.join(", ")}.`
    : error.message;
}

export default function Planner() {
  const { user, db, mutate, notify } = useApp();
  const { foods } = db;
  const location = useLocation();
  const [view, setView] = useState("day"),
    [date, setDate] = useState(location.state?.date || today()),
    [selected, setSelected] = useState(null),
    [log, setLog] = useState(null),
    [portion, setPortion] = useState(null),
    [servings, setServings] = useState(1),
    [history, setHistory] = useState(false),
    [picker, setPicker] = useState(null);
  const [builder, setBuilder] = useState(false);
  const [requiredBudget, setRequiredBudget] = useState(null);
  const [options, setOptions] = useState({
    week: "",
    budget: "",
    people: 1,
    preference: "balanced",
  });
  const [extra, setExtra] = useState(0);
  const [plannerTool, setPlannerTool] = useState(null);
  const [repair, setRepair] = useState(false);
  const [preview, setPreview] = useState(null);
  const [removal, setRemoval] = useState(null);
  const [choiceResult, setChoiceResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const monday = weekStart(date),
    days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const thisWeek = weekStart();
  const upcomingWeeks = Array.from({ length: 10 }, (_, i) =>
    addDays(thisWeek, i * 7),
  );
  const dayPlan = user.plan.filter((entry) => entry.date === date);
  const loggedPlanIds = new Set(user.logs.map((log) => log.planId));
  // Exclude logged meals so a swap cannot change what was already eaten.
  const repairMeals = user.plan.filter(
    (entry) =>
      weekStart(entry.date) === monday &&
      monday >= thisWeek &&
      entry.date <= addDays(today(), 70) &&
      entry.snapshot &&
      !loggedPlanIds.has(entry.id),
  );
  const openSlots = slots.filter(
    (slot) => !dayPlan.some((entry) => entry.slot === slot),
  );
  const currentChoices =
    choiceResult?.picker === picker && choiceResult?.revision === user.revision
      ? choiceResult
      : null;
  const availableIds = new Set(currentChoices?.recipeIds);
  const estimates = new Map(
    currentChoices?.alternatives?.map((row) => [row.id, row]),
  );
  const choices = picker
    ? db.recipes
        .filter(
          (recipe) =>
            availableIds.has(recipe.id) && recipe.id !== picker.recipeId,
        )
        .sort(
          (a, b) =>
            Number(estimates.get(a.id)?.total > estimates.get(a.id)?.budget) -
              Number(
                estimates.get(b.id)?.total > estimates.get(b.id)?.budget,
              ) ||
            Number(b.category === picker.slot) -
              Number(a.category === picker.slot) ||
            Number((estimates.get(b.id)?.delta ?? 0) < 0) -
              Number((estimates.get(a.id)?.delta ?? 0) < 0) ||
            (estimates.get(a.id)?.nutritionDistance ?? 0) -
              (estimates.get(b.id)?.nutritionDistance ?? 0) ||
            (estimates.get(a.id)?.total ?? 0) -
              (estimates.get(b.id)?.total ?? 0),
        )
    : [];

  useEffect(() => {
    if (!picker) return;
    const controller = new AbortController();
    const revision = user.revision;
    api("/planner/choices", {
      method: "POST",
      signal: controller.signal,
      body: {
        id: picker.id,
        date: picker.date,
        slot: picker.slot,
        servings: picker.servings || 1,
        extra: picker.extra || 0,
      },
    })
      .then(({ recipeIds, alternatives }) => {
        if (!controller.signal.aborted)
          setChoiceResult({ picker, revision, recipeIds, alternatives });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setChoiceResult({ picker, revision, error: plannerError(error) });
      });
    return () => controller.abort();
  }, [picker, user.revision]);

  function openPicker(nextPicker) {
    setError("");
    setChoiceResult(null);
    setPicker(nextPicker);
  }

  async function quote(kind, input) {
    setBusy(true);
    setError("");
    setRequiredBudget(null);
    try {
      const result = await post(
        {
          week: "/planner/preview",
          entry: "/planner/entry/preview",
          repeat: "/planner/repeat/preview",
        }[kind],
        input,
      );
      setBuilder(false);
      setPicker(null);
      setPortion(null);
      setPlannerTool(null);
      setPreview({
        ...result,
        input: {
          ...input,
          replace: undefined,
          recipeRanks: result.recipeRanks,
          picks: result.picks,
        },
        kind,
      });
      if (
        kind === "week" &&
        input.variant &&
        !input.picks?.length &&
        JSON.stringify(result.picks) === JSON.stringify(preview?.picks)
      )
        setError(
          "The same meals still fit best. Try replacing a specific meal.",
        );
    } catch (error) {
      setError(plannerError(error));
      if (kind === "week" && error.details?.shortfall)
        setRequiredBudget(error.details.knownCost);
      return plannerError(error);
    } finally {
      setBusy(false);
    }
  }
  async function savePreview() {
    setBusy(true);
    setError("");
    try {
      await mutate(
        {
          week: "/planner/apply",
          entry: "/planner/entry",
          repeat: "/planner/repeat/apply",
        }[preview.kind],
        {
          ...preview.input,
          revision: preview.revision,
          checkoutVersion: preview.checkoutVersion,
        },
      );
      if (preview.kind !== "entry") {
        setDate(preview.input.week);
        setView("week");
      }
      setPreview(null);
      notify(
        preview.kind === "week"
          ? "Meal plan and shopping list saved."
          : "Meal plan saved.",
      );
    } catch (error) {
      if (error.status === 409)
        setPreview((value) => value && { ...value, outdated: true });
      setError(plannerError(error));
    } finally {
      setBusy(false);
    }
  }
  function chooseRecipe(recipe) {
    return quote("entry", {
      id: picker.id,
      date: picker.date,
      slot: picker.slot,
      servings: picker.servings || 1,
      extra: picker.extra || 0,
      recipeId: recipe.id,
    });
  }
  async function removeMeal() {
    const { id } = removal;
    try {
      await mutate("/planner/entry/remove", { id });
      notify("Meal removed from your plan.");
    } catch (error) {
      notify(plannerError(error));
    }
  }
  function editPortion(e) {
    e.preventDefault();
    return quote("entry", {
      id: portion.id,
      date: portion.date,
      slot: portion.slot,
      recipeId: portion.recipeId,
      variantId: portion.snapshot?.variantId,
      servings,
      extra,
    });
  }
  const card = (p, small = false) => {
    const r = p.snapshot || db.recipes.find((r) => r.id === p.recipeId);
    if (!r)
      return <p key={p.id}>Recipe unavailable for {p.slot.toLowerCase()}.</p>;
    const safe = isSafeRecipe(r, foods, user.profile?.allergies || []),
      done = user.logs.some((l) => l.planId === p.id);
    const linked = user.plan.filter((row) => row.leftoverFrom === p.id);
    const unassigned = round(
      (p.extra || 0) - linked.reduce((n, row) => n + row.servings, 0),
      2,
    );
    return (
      <article className={`plan-card ${small ? "compact" : ""}`} key={p.id}>
        <button
          className={`plan-emoji emoji-${p.slot.toLowerCase()}`}
          onClick={() => setSelected({ ...p, snapshot: r })}
          aria-label={`View ${r.name}`}
        >
          <RecipeArtwork recipe={r} />
          <RecipeFlag recipe={r} className="plan-image-flag" />
        </button>
        <div className="plan-card-copy">
          <span className="eyebrow">{p.slot}</span>
          <h3>
            <button onClick={() => setSelected({ ...p, snapshot: r })}>
              {r.name}
            </button>
          </h3>
          <p>
            {round(recipeNutrition(r, foods, p.servings).calories)} kcal ·{" "}
            {r.time} min
          </p>
          <div className="plan-actions">
            {p.date >= today() &&
            !done &&
            !p.skipped &&
            !p.leftoverFrom &&
            !linked.length ? (
              <button
                className="text-button"
                onClick={() => {
                  setPortion({ ...p, snapshot: r });
                  setServings(p.servings);
                  setExtra(p.extra || 0);
                }}
              >
                {p.servings} serving{p.servings !== 1 ? "s" : ""}
                <Icon name="edit" size={13} />
              </button>
            ) : (
              <span>
                {p.servings} serving{p.servings !== 1 ? "s" : ""}
              </span>
            )}
            {p.extra > 0 && <Pill>+{p.extra} for leftovers</Pill>}
            {p.leftoverFrom && <Pill>Leftovers · already in basket</Pill>}
            {!p.skipped && unassigned > 0 && addDays(p.date, 3) >= today() && (
              <button
                className="text-button"
                onClick={() =>
                  setPlannerTool({ type: "leftover", source: p, unassigned })
                }
              >
                Schedule leftovers
              </button>
            )}
            {!done && !p.skipped && p.date >= today() && (
              <>
                <button
                  className="text-button"
                  disabled={Boolean(p.leftoverFrom || linked.length)}
                  onClick={() => openPicker(p)}
                  aria-label={`Swap ${r.name}`}
                >
                  Swap
                </button>
                <button
                  className="text-button"
                  disabled={Boolean(linked.length)}
                  onClick={() => setRemoval({ id: p.id, name: r.name })}
                  aria-label={`Remove ${r.name} from plan`}
                >
                  <Icon name="trash" size={16} />
                </button>
              </>
            )}
            {!done && <MealSkipButton entry={p} />}
            {p.skipped ? (
              <Pill>Skipped</Pill>
            ) : done ? (
              <Pill>
                <Icon name="check" size={13} />
                Logged
              </Pill>
            ) : (
              <button
                className="btn-soft"
                disabled={!safe || p.date > today()}
                onClick={() => setLog({ ...p, snapshot: r })}
              >
                <Icon name="plus" size={15} />
                Log meal
              </button>
            )}
          </div>
          {!safe && (
            <small className="field-error">
              The catalogue cannot verify allergy safety for this meal.
            </small>
          )}
        </div>
      </article>
    );
  };
  if (!user.onboarded)
    return (
      <>
        <PageHeading title="Meal planner" />
        <Empty
          title="Finish setup to plan meals"
          text="Add your goal, diet, daily targets, budget and selected stores."
          action={
            <Link className="btn-primary" to="/profile">
              Finish setup
            </Link>
          }
        />
      </>
    );
  const checkoutKnown =
    preview && preview.quote.totals.estimated + preview.quote.totals.actual;
  const shortfall =
    preview && Math.max(0, checkoutKnown - preview.quote.budget);
  return (
    <>
      <PageHeading
        eyebrow="Nutrition"
        title="Meal planner"
        description="Choose your recipes, adjust servings and log the meals you eat."
        action={
          <div className="action-row">
            <button
              className="btn-primary"
              onClick={() => {
                setError("");
                setRequiredBudget(null);
                setOptions({
                  ...options,
                  week:
                    monday > thisWeek && upcomingWeeks.includes(monday)
                      ? monday
                      : addDays(thisWeek, 7),
                  budget: "",
                  people: 1,
                });
                setBuilder(true);
              }}
            >
              <Icon name="spark" size={17} />
              {user.planNeedsReview
                ? "Revise remaining meals"
                : "Generate week"}
            </button>
            <button className="btn-soft" onClick={() => setHistory(true)}>
              <Icon name="clock" size={17} />
              Plan history
            </button>
            <button
              className="btn-soft"
              type="button"
              onClick={() => setPlannerTool({ type: "repeat" })}
            >
              <Icon name="calendar" size={16} /> Repeat a past week
            </button>
          </div>
        }
      />
      <div className="planner-toolbar">
        <div className="date-switch">
          <button
            className="icon-btn"
            aria-label="Previous week"
            onClick={() => setDate(addDays(date, -7))}
          >
            <Icon name="chevron" style={{ transform: "rotate(180deg)" }} />
          </button>
          <strong>
            {niceDate(monday)} –{" "}
            {niceDate(addDays(monday, 6), { year: "numeric" })}
          </strong>
          <button
            className="icon-btn"
            aria-label="Next week"
            onClick={() => setDate(addDays(date, 7))}
          >
            <Icon name="chevron" />
          </button>
          <button className="text-button" onClick={() => setDate(today())}>
            Today
          </button>
        </div>
        <div className="segmented slim">
          <button
            className={view === "day" ? "selected" : ""}
            aria-pressed={view === "day"}
            onClick={() => setView("day")}
          >
            Day
          </button>
          <button
            className={view === "week" ? "selected" : ""}
            aria-pressed={view === "week"}
            onClick={() => setView("week")}
          >
            Week
          </button>
        </div>
      </div>
      {(repairMeals.length > 0 || user.mealReviews?.length > 0) && (
        <div className="planner-week-extras">
          {repairMeals.length > 0 && (
            <button
              type="button"
              className="btn-soft"
              onClick={() => setRepair(true)}
            >
              <Icon name="spark" size={17} /> Save my week
            </button>
          )}
          {user.mealReviews?.length > 0 && (
            <Link className="text-button" to="/food-log">
              <Icon name="heart" size={16} /> Meal reviews guide your picks
            </Link>
          )}
        </div>
      )}
      {repair && repairMeals.length > 0 && (
        <WeekRepair meals={repairMeals} onClose={() => setRepair(false)} />
      )}
      {user.planNeedsReview && (
        <p className="note-box planner-notice">
          Your profile or targets changed. Review each upcoming meal by
          adjusting its serving, swapping the recipe or removing it.
        </p>
      )}
      {user.profile.allergies.length > 0 && (
        <p className="note-box planner-notice">
          The catalogue does not have verified product labels and cross-contact
          information for your saved allergies. Browse recipes and log meals you
          verify yourself.
        </p>
      )}
      {view === "day" ? (
        <>
          <div className="week-tabs">
            {days.map((d) => (
              <button
                key={d}
                className={date === d ? "selected" : ""}
                aria-pressed={date === d}
                onClick={() => setDate(d)}
              >
                <span>
                  {
                    niceDate(d, { weekday: "short" })
                      .split(",")[0]
                      .split(" ")[0]
                  }
                </span>
                <strong>{Number(d.slice(-2))}</strong>
                {d === today() && <i />}
              </button>
            ))}
          </div>
          <div className="day-plan">{dayPlan.map((p) => card(p))}</div>
          {date >= today() && openSlots.length > 0 && (
            <button
              className="btn-soft planner-add"
              onClick={() =>
                openPicker({ date, slot: openSlots[0], servings: 1 })
              }
            >
              <Icon name="plus" size={16} /> Plan a meal
            </button>
          )}
        </>
      ) : (
        <div className="week-plan">
          {days.map((d) => {
            const meals = user.plan.filter((p) => p.date === d);
            const nextSlot = slots.find(
              (slot) => !meals.some((p) => p.slot === slot),
            );
            return (
              <section key={d}>
                <h3>{niceDate(d, { weekday: "short" })}</h3>
                {meals.map((p) => card(p, true))}
                {d >= today() && nextSlot && (
                  <button
                    className="text-button"
                    onClick={() => {
                      setDate(d);
                      setView("day");
                      openPicker({ date: d, slot: nextSlot, servings: 1 });
                    }}
                  >
                    <Icon name="plus" size={14} /> Plan a meal
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}
      {plannerTool && (
        <PlannerTools
          tool={plannerTool}
          user={user}
          slots={slots}
          weeks={upcomingWeeks}
          onClose={() => setPlannerTool(null)}
          onRepeat={(input) => quote("repeat", input)}
          onLeftover={async (input) => {
            await mutate("/planner/leftovers", input);
            setDate(input.date);
            setPlannerTool(null);
            notify(
              "Leftovers scheduled. The grocery list counts the ingredients only once.",
            );
          }}
        />
      )}
      <RecipeDetails
        initialServings={selected?.servings}
        recipe={selected?.snapshot}
        planEntry={
          selected &&
          selected.date >= today() &&
          !selected.skipped &&
          !selected.leftoverFrom &&
          !user.logs.some((row) => row.planId === selected.id)
            ? selected
            : null
        }
        onHide={() => setSelected(null)}
        onLog={
          selected &&
          !selected.skipped &&
          selected.date <= today() &&
          !user.logs.some((l) => l.planId === selected.id)
            ? () => {
                setLog(selected);
                setSelected(null);
              }
            : undefined
        }
      />
      <Dialog
        show={!!picker}
        onHide={() => setPicker(null)}
        title={picker?.id ? `Swap ${picker.slot.toLowerCase()}` : "Plan a meal"}
      >
        {picker && (
          <>
            {!picker.id && (
              <Field label="Meal" id="planned-slot">
                <select
                  id="planned-slot"
                  value={picker.slot}
                  onChange={(event) =>
                    openPicker({ ...picker, slot: event.target.value })
                  }
                >
                  {openSlots.map((slot) => (
                    <option key={slot}>{slot}</option>
                  ))}
                </select>
              </Field>
            )}
            <p className="muted small-text">
              Recipes with priced ingredients for your selected stores and a
              complete checkout estimate.
            </p>
            {!currentChoices && (
              <WorkingStatus mascot>Checking recipe prices…</WorkingStatus>
            )}
            {currentChoices?.error && (
              <p role="alert" className="form-error">
                {currentChoices.error}
              </p>
            )}
            {busy && <WorkingStatus>Pricing the basket…</WorkingStatus>}
            <div className="planner-picker">
              {choices.map((recipe) => (
                <button
                  key={recipe.id}
                  disabled={busy}
                  onClick={() => chooseRecipe(recipe)}
                >
                  <span
                    className={`picker-emoji emoji-${recipe.category.toLowerCase()}`}
                  >
                    <RecipeArtwork recipe={recipe} />
                  </span>
                  <span>
                    <strong>{recipe.name}</strong>
                    <small>
                      {recipe.category} · {recipe.time} min ·{" "}
                      {round(
                        recipeNutrition(recipe, foods, picker.servings || 1)
                          .calories,
                      )}{" "}
                      kcal
                    </small>
                    {estimates.has(recipe.id) && (
                      <small>
                        {money(estimates.get(recipe.id).total)} for the week
                        {estimates.get(recipe.id).delta !== null &&
                          picker.id &&
                          ` · ${estimates.get(recipe.id).delta > 0 ? "+" : ""}${money(estimates.get(recipe.id).delta)}`}
                        {estimates.get(recipe.id).total >
                          estimates.get(recipe.id).budget && " · Over budget"}
                      </small>
                    )}
                  </span>
                  <Icon name="plus" size={16} />
                </button>
              ))}
            </div>
            {currentChoices && !currentChoices.error && !choices.length && (
              <p role="status" className="muted">
                No matching recipes have a complete basket price for this meal.
                Try another meal or review your{" "}
                <Link to="/profile">store preferences</Link>.
              </p>
            )}
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
          </>
        )}
      </Dialog>
      {log && (
        <LogRecipeDialog
          key={log.id || log.recipeId}
          recipe={log.snapshot}
          entry={log}
          onHide={() => setLog(null)}
        />
      )}
      <Dialog
        show={!!portion}
        onHide={() => setPortion(null)}
        title="Adjust your serving"
      >
        <form onSubmit={editPortion}>
          <p>{portion?.snapshot.name}</p>
          <Field
            label="Servings"
            name="plan-servings"
            type="number"
            min="0.1"
            max="30"
            step="0.1"
            value={servings}
            onChange={(e) => setServings(Number(e.target.value))}
            required
          />
          <Field
            label="Extra servings to cook for leftovers"
            name="extra-portion"
            type="number"
            min="0"
            max="6"
            step=".1"
            value={extra}
            onChange={(event) => setExtra(Number(event.target.value))}
          />
          <p className="form-hint">
            This updates the plan and its weekly shopping quantities. Past food
            logs keep the portions you ate.
          </p>
          {busy && <WorkingStatus>Pricing the basket…</WorkingStatus>}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <button className="btn-primary" type="submit" disabled={busy}>
            Preview serving change
          </button>
        </form>
      </Dialog>
      <Dialog
        show={builder}
        onHide={() => {
          if (!busy) setBuilder(false);
        }}
        title="Generate a meal plan"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const { budget, ...plan } = options;
            void quote("week", {
              ...plan,
              weeklyBudget: toMillimes(Number(budget)),
            });
          }}
        >
          <p>
            We’ll plan breakfast, lunch and dinner for the week of{" "}
            {options.week && niceDate(options.week)}. Review the meals and
            grocery estimate before saving.
          </p>
          <fieldset disabled={busy} className="weekly-plan-fields">
            <div className="form-grid">
              <Field
                label="Budget for this week (TND)"
                name="plan-budget"
                type="number"
                min="0.001"
                max="5000"
                step="0.001"
                placeholder={String(user.profile.budget)}
                value={options.budget}
                required
                onChange={(event) =>
                  setOptions({ ...options, budget: event.target.value })
                }
              />
              <Field
                label="People"
                name="plan-people"
                type="number"
                min="1"
                max="6"
                value={options.people}
                required
                onChange={(event) =>
                  setOptions({ ...options, people: Number(event.target.value) })
                }
              />
            </div>
            <details className="weekly-plan-preference">
              <summary>Planning preferences</summary>
              <Field label="Plan focus" id="week-plan-focus">
                <select
                  id="week-plan-focus"
                  value={options.preference}
                  onChange={(event) =>
                    setOptions({ ...options, preference: event.target.value })
                  }
                >
                  <option value="balanced">Balanced</option>
                  <option value="pantry">Use my pantry first</option>
                  <option value="variety">More variety</option>
                  <option value="economy">Lower grocery cost</option>
                  <option value="quick">Quick and easy</option>
                  <option value="international">
                    Explore different cuisines
                  </option>
                </select>
              </Field>
            </details>
          </fieldset>
          {error && (
            <PandaMessage
              expression="worried"
              size={32}
              role="alert"
              className="form-error"
            >
              {error}
            </PandaMessage>
          )}
          {requiredBudget > 0 && (
            <button
              type="button"
              className="btn-soft"
              onClick={() =>
                setOptions({
                  ...options,
                  budget: String(requiredBudget / 1000),
                })
              }
            >
              Use {money(requiredBudget)} budget
            </button>
          )}
          {busy && (
            <WorkingStatus mascot>
              Choosing meals and checking grocery prices…
            </WorkingStatus>
          )}
          <button className="btn-primary" disabled={busy || !options.budget}>
            Preview plan
          </button>
        </form>
      </Dialog>
      {preview?.kind === "week" && (
        <WeekPlanPreview
          preview={preview}
          user={user}
          foods={foods}
          recipes={db.recipes}
          busy={busy}
          error={error}
          onClose={() => setPreview(null)}
          onSave={savePreview}
          onRefresh={() =>
            quote(
              "week",
              preview.outdated
                ? preview.input
                : {
                    ...preview.input,
                    picks: [],
                    avoidRecipes: [
                      ...new Set(preview.picks.map((pick) => pick.recipeId)),
                    ],
                    variant: (preview.input.variant || 0) + 1,
                  },
            )
          }
          onSwap={(meal) =>
            quote("week", {
              ...preview.input,
              replace: {
                date: meal.date,
                slot: meal.slot,
                recipeId: meal.recipeId,
              },
            })
          }
          onServings={(meal, amount) =>
            quote("week", {
              ...preview.input,
              picks: preview.picks.map((pick) =>
                pick.date === meal.date && pick.slot === meal.slot
                  ? { ...pick, servings: amount }
                  : pick,
              ),
            })
          }
        />
      )}
      <Dialog
        show={Boolean(preview && preview.kind !== "week")}
        onHide={() => setPreview(null)}
        title="Review your checkout estimate"
        wide
      >
        {preview && preview.kind !== "week" && (
          <>
            <p>
              {preview.quote.chosenStore || preview.quote.stores.join(" and ")}{" "}
              · Weekly budget {money(preview.quote.budget)}
            </p>
            <p>
              <strong>
                {preview.quote.totals.total === null
                  ? `${money(checkoutKnown)} in known costs`
                  : `${money(checkoutKnown)} estimated total`}
              </strong>
            </p>
            {shortfall > 0 && (
              <p className="alert-banner" role="alert">
                Known costs exceed your budget by {money(shortfall)}.{" "}
                <Link to="/profile">Revise your budget</Link> or choose fewer
                meals.
              </p>
            )}
            {preview.quote.totals.missing.length > 0 && (
              <>
                <p>
                  There is no full basket total. The selected stores lack a
                  usable reviewed price for these ingredients:
                </p>
                <ul>
                  {preview.quote.totals.missing.map((item) => (
                    <li key={item.id}>
                      <IngredientEmoji item={item} />
                      {item.ingredientName || item.name} ·{" "}
                      {item.needed || item.count} {item.unit}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {preview.entries && (
              <details open={preview.entries.length <= 8}>
                <summary>
                  Preview {preview.entries.length} planned meals
                </summary>
                <ul className="plan-draft-meals">
                  {preview.entries.map((entry) => (
                    <li key={entry.id}>
                      {niceDate(entry.date)} · {entry.slot} ·{" "}
                      {entry.snapshot.name} · {entry.servings} servings
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {preview.skipped?.length > 0 && (
              <p className="form-hint">
                Skipped {preview.skipped.length} meals because the slot was
                occupied, the date had passed, or the meal was a leftover or no
                longer fit your profile.
              </p>
            )}
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            {busy && <WorkingStatus>Checking your estimate…</WorkingStatus>}
            <div className="action-row">
              <button
                className="btn-primary"
                onClick={savePreview}
                disabled={
                  busy ||
                  preview.outdated ||
                  shortfall > 0 ||
                  preview.quote.totals.total === null
                }
              >
                Confirm and save
              </button>
              {error && (
                <button
                  className="btn-soft"
                  disabled={busy}
                  onClick={() => quote(preview.kind, preview.input)}
                >
                  Refresh preview
                </button>
              )}
            </div>
          </>
        )}
      </Dialog>
      <Confirm
        show={Boolean(removal)}
        onHide={() => setRemoval(null)}
        onConfirm={removeMeal}
        title="Remove planned meal?"
        text={
          removal &&
          `${removal.name} will be removed from your plan and the shopping list will be recalculated.`
        }
        button="Remove meal"
      />
      <Dialog
        show={history}
        onHide={() => setHistory(false)}
        title="Previous plan versions"
      >
        {user.planHistory.length ? (
          user.planHistory.map((v) => (
            <details className="history-entry" key={v.id}>
              <summary>
                {v.label} · {v.date}
              </summary>
              {v.entries.map((p) => (
                <p key={p.id}>
                  {p.date} · {p.slot} ·{" "}
                  {p.snapshot?.name ||
                    db.recipes.find((r) => r.id === p.recipeId)?.name ||
                    "Recipe unavailable"}{" "}
                  · {p.servings} serving(s)
                </p>
              ))}
            </details>
          ))
        ) : (
          <Empty
            title="No previous versions"
            text="Changing a meal or serving saves a copy of the previous plan here."
          />
        )}
      </Dialog>
    </>
  );
}
