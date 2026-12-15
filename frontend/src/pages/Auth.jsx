import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  Brand,
  Dialog,
  Field,
  Icon,
  Intro,
  PandaMessage,
} from "../components/shared/UI";
import ThemeControl from "../components/shared/ThemeControl";
import { featuredCouscous } from "../data/featuredCouscous";
import { api, post } from "../lib/api";
import { usernameHint, usernamePattern } from "../lib/username";
import { termsVersion } from "../lib/terms";

const RecipeDetails = lazy(() =>
  import("../components/recipes/RecipeDetails").then((module) => ({
    default: module.RecipeDetails,
  })),
);

const toolkit = [
  {
    title: "Meal planner",
    icon: "food",
    color: "ochre",
    id: "planner",
    detail:
      "Build your week around local recipes and portions that fit your goals.",
    preview:
      "Pick couscous for Friday dinner, set it for four servings, and preview the grocery cost before you save.",
  },
  {
    title: "Shopping & pantry",
    icon: "bag",
    color: "sage",
    id: "shopping",
    detail: "Plan your basket in TND and use what you already have at home.",
    preview:
      "Dinner needs 600 g of rice and you have 200 g at home. Your list shows which packs cover the remaining 400 g and what they cost.",
  },
  {
    title: "Activity tracker",
    icon: "steps",
    color: "clay",
    id: "activity",
    detail:
      "Log your steps, record activities, and review estimated calories burned.",
    preview:
      "Just back from a walk? Log how many minutes you walked. You can also enter your step count for the day.",
  },
  {
    title: "Progress journal",
    icon: "chart",
    color: "slate",
    id: "progress",
    detail: "See your weight trend and keep a record of your check-ins.",
    preview:
      "Add your weight and a note at each check-in. Switch between a month and three months to see how your trend changes.",
  },
];
const usernameFeedback = {
  checking: ["thinking", "Checking username…"],
  available: ["happy", "Username available."],
  taken: ["sad", "That username is already taken."],
  invalid: ["worried", usernameHint],
  unavailable: ["worried", "Username check is unavailable right now."],
};
function AccountDialog({ mode, changeMode, close }) {
  const { login, register } = useApp();
  const [values, setValues] = useState({
    firstName: "",
    username: "",
    email: "",
    identifier: "",
    password: "",
    adult: false,
    remember: false,
  });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [usernameCheck, setUsernameCheck] = useState(null);
  const [checkAttempt, setCheckAttempt] = useState(0);
  const signingUp = mode === "register";
  const recovery = mode === "recover";
  const candidate = values.username.trim().toLowerCase();
  const validUsername = usernamePattern.test(candidate);
  const usernameStatus = !validUsername
    ? "invalid"
    : usernameCheck?.candidate === candidate
      ? usernameCheck.status
      : "checking";
  const canRegister = validUsername && usernameStatus === "available";
  const invalidName =
    Boolean(candidate) && ["invalid", "taken"].includes(usernameStatus);
  const [expression, usernameMessage] = usernameFeedback[usernameStatus];
  useEffect(() => {
    if (!signingUp || !validUsername) return;
    const controller = new AbortController();
    const update = (status, reason) => {
      if (!controller.signal.aborted)
        setUsernameCheck({ candidate, status, reason });
    };
    // Wait briefly for typing to pause before checking availability.
    const timer = setTimeout(async () => {
      try {
        const { available } = await api("/auth/username-availability", {
          method: "POST",
          body: { username: candidate },
          signal: controller.signal,
        });
        update(
          typeof available === "boolean"
            ? available
              ? "available"
              : "taken"
            : "unavailable",
        );
      } catch (err) {
        update("unavailable", err.status === 429 ? err.message : undefined);
      }
    // Cancel both scheduled and in-flight checks for the old username.
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [candidate, signingUp, validUsername, checkAttempt]);
  const fieldProps = (name) => ({
    name,
    value: values[name],
    required: true,
    onChange: (event) => {
      setError("");
      setValues((v) => ({ ...v, [name]: event.target.value }));
    },
  });
  async function submit(event) {
    event.preventDefault();
    if (busy || (signingUp && (!canRegister || !acceptedTerms))) return;
    setBusy(true);
    setError("");
    try {
      if (recovery)
        setMessage(
          (await post("/auth/forgot-password", { email: values.email }))
            .message,
        );
      else if (signingUp) {
        const { firstName, username, email, password, adult, remember } =
          values;
        await register({
          firstName,
          username,
          email,
          password,
          adult,
          remember,
          termsVersion,
        });
      } else
        await login({
          identifier: values.identifier,
          password: values.password,
          remember: values.remember,
        });
    } catch (error) {
      if (signingUp && error.details?.field === "username")
        setUsernameCheck({ candidate, status: "taken" });
      else setError(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      show
      onHide={close}
      title={
        recovery
          ? "Recover your password"
          : signingUp
            ? "Create your account"
            : "Welcome back"
      }
    >
      <form className="account-form" onSubmit={submit}>
        {signingUp && (
          <div className="form-grid">
            <Field
              label="First name"
              autoComplete="given-name"
              maxLength={80}
              {...fieldProps("firstName")}
            />
            <Field
              label="Username"
              autoComplete="username"
              minLength={3}
              maxLength={30}
              aria-invalid={invalidName}
              aria-describedby={
                candidate ? "signup-username-status" : undefined
              }
              {...fieldProps("username")}
              hint={
                candidate && (
                  <>
                    <PandaMessage
                      expression={expression}
                      size={32}
                      id="signup-username-status"
                      className={`username-feedback ${usernameStatus}`}
                    >
                      {usernameStatus === "unavailable" && usernameCheck?.reason
                        ? usernameCheck.reason
                        : usernameMessage}
                    </PandaMessage>
                    {usernameStatus === "unavailable" && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          setUsernameCheck(null);
                          setCheckAttempt((attempt) => attempt + 1);
                        }}
                      >
                        Retry username check
                      </button>
                    )}
                  </>
                )
              }
            />
          </div>
        )}
        <Field
          label={signingUp || recovery ? "Email address" : "Email or username"}
          type={signingUp || recovery ? "email" : "text"}
          autoComplete={signingUp || recovery ? "email" : "username"}
          maxLength={254}
          {...fieldProps(signingUp || recovery ? "email" : "identifier")}
        />
        {!recovery && (
          <>
            <div className="account-password">
              <Field
                label="Password"
                autoComplete={signingUp ? "new-password" : "current-password"}
                type={showPassword ? "text" : "password"}
                minLength={8}
                maxLength={128}
                placeholder="At least 8 characters"
                {...fieldProps("password")}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? "Hide" : "Show"}
              </button>
            </div>
            {signingUp && (
              <label className="check-label">
                <input
                  type="checkbox"
                  required
                  checked={values.adult}
                  onChange={(event) =>
                    setValues({ ...values, adult: event.target.checked })
                  }
                />{" "}
                I confirm that I am at least 18 years old.
              </label>
            )}
            {signingUp && (
              <div>
                <label className="check-label">
                  <input
                    type="checkbox"
                    required
                    checked={acceptedTerms}
                    onChange={(event) => setAcceptedTerms(event.target.checked)}
                  />
                  I agree to the Terms of Service and acknowledge the Privacy
                  Notice.
                </label>
                <Link
                  to="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-button"
                >
                  Read the Terms of Service and Privacy Notice
                </Link>
              </div>
            )}
            <label className="check-label">
              <input
                type="checkbox"
                checked={values.remember}
                onChange={(event) =>
                  setValues({ ...values, remember: event.target.checked })
                }
              />{" "}
              Remember me
            </label>
          </>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="form-hint">
            {message}
          </p>
        )}
        {recovery && (
          <Link className="text-button" to="/reset-password">
            I already have a recovery code
          </Link>
        )}
        <button
          className="landing-primary account-submit"
          disabled={busy || (signingUp && (!canRegister || !acceptedTerms))}
        >
          {busy
            ? "Please wait…"
            : recovery
              ? "Send reset link"
              : signingUp
                ? "Create account"
                : "Sign in"}{" "}
          <Icon name="arrow" size={17} />
        </button>
        <p className="account-switch">
          {!recovery &&
            (signingUp ? "Already have an account?" : "New to Wellora?")}{" "}
          <button
            type="button"
            onClick={() => {
              setError("");
              setMessage("");
              setShowPassword(false);
              setValues((v) => ({ ...v, password: "" }));
              changeMode(signingUp || recovery ? "login" : "register");
            }}
          >
            {recovery
              ? "Back to sign in"
              : signingUp
                ? "Sign in"
                : "Create an account"}
          </button>
        </p>
        {!signingUp && !recovery && (
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setError("");
              setMessage("");
              setValues({
                ...values,
                email: values.identifier.includes("@") ? values.identifier : "",
                password: "",
              });
              changeMode("recover");
            }}
          >
            Forgot password?
          </button>
        )}
        {import.meta.env.DEV && !signingUp && !recovery && (
          <details className="admin-hint">
            <summary>Classroom sign-in · John Smith</summary>
            <p>
              amine@wellora.com
              <br />
              Classroom password <strong>12345678</strong>
            </p>
          </details>
        )}
      </form>
    </Dialog>
  );
}

export default function Auth() {
  const { user, storageError, refresh } = useApp();
  const sessionUnavailable = Boolean(storageError);
  const [mode, setMode] = useState(null);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [featuredRecipe, setFeaturedRecipe] = useState(null);
  const [intro, setIntro] = useState(
    () =>
      !user && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const closeIntro = useCallback(() => setIntro(false), []);
  const [activeTool, setActiveTool] = useState(null);
  useEffect(() => {
    if (user) return;
    const controller = new AbortController();
    let retry;
    async function loadFeatured(canRetry) {
      try {
        const { recipe } = await api("/catalogue/featured", {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setFeaturedRecipe(recipe);
      } catch (error) {
        if (
          canRetry &&
          !controller.signal.aborted &&
          (error.status === 0 || error.status >= 500)
        )
          retry = setTimeout(() => loadFeatured(false), 750);
      }
    }
    void loadFeatured(true);
    return () => {
      clearTimeout(retry);
      controller.abort();
    };
  }, [user?.id, sessionUnavailable]);
  if (user)
    return (
      <Navigate to={user.role === "admin" ? "/admin" : "/today"} replace />
    );
  return (
    <div className="landing" id="overview">
      <a
        className="skip-link"
        href="#landing-main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("landing-main").focus();
        }}
      >
        Skip to content
      </a>
      {intro && <Intro onClose={closeIntro} />}
      <header className="visitor-nav">
        <div className="visitor-nav-inner">
          <button
            className="home-brand"
            aria-label="Wellora home"
            onClick={() =>
              document.getElementById("overview")?.scrollIntoView({
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "auto"
                  : "smooth",
              })
            }
          >
            <Brand />
          </button>
          <div className="visitor-tools">
            <ThemeControl />
            <span className="nav-rule" />
            <button className="nav-signin" onClick={() => setMode("login")}>
              Sign in <Icon name="arrow" size={15} />
            </button>
          </div>
        </div>
      </header>
      <main id="landing-main" tabIndex={-1} className="landing-main">
        {storageError && (
          <div className="alert-banner">
            <span role="alert">{storageError}</span>{" "}
            <button className="text-button" type="button" onClick={refresh}>
              Try again
            </button>
          </div>
        )}
        <section className="landing-hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <div className="editorial-kicker">
              <i />
              NUTRITION &amp; FITNESS
            </div>
            <h1 id="hero-title">
              Eat well.
              <br />
              <em>Move well.</em>
            </h1>
            <p>
              Plan your meals, shop within your budget, and track your daily
              movement. Made for life in Tunisia.
            </p>
            <div className="hero-actions">
              <button
                className="landing-primary"
                onClick={() => setMode("register")}
              >
                Get started <Icon name="arrow" size={18} />
              </button>
              <button
                className="landing-secondary"
                onClick={() => setMode("login")}
              >
                Sign in
              </button>
            </div>
            <div className="hero-location">
              <Icon name="pin" size={15} /> Tunisia
            </div>
          </div>
          <button
            className="recipe-feature"
            onClick={() => featuredRecipe && setRecipeOpen(true)}
            disabled={!featuredRecipe}
            aria-label={
              featuredRecipe
                ? `View recipe for ${featuredRecipe.name}`
                : featuredCouscous.name
            }
            aria-describedby="featured-kitchen-note"
          >
            <img
              src="/editorial/couscous.webp"
              srcSet="/editorial/couscous-480.webp 480w, /editorial/couscous-840.webp 840w, /editorial/couscous.webp 1402w"
              sizes="(max-width: 640px) calc(100vw - 36px), (max-width: 1350px) 47vw, 650px"
              fetchPriority="high"
              width="1402"
              height="1122"
              alt="A bowl of couscous with chickpeas, vegetables and a lemon wedge"
            />
            <span className="feature-badge" id="featured-kitchen-note">
              <Icon name="book" size={14} /> {featuredCouscous.kitchenNote}
            </span>
            <span className="feature-caption">
              <span>
                <small>
                  {featuredRecipe ? (
                    <>
                      <Icon name="clock" size={14} /> {featuredRecipe.time} min{" "}
                      <i /> {featuredRecipe.category}
                    </>
                  ) : (
                    "Tunisian kitchen"
                  )}
                </small>
                <strong>{featuredRecipe?.name || featuredCouscous.name}</strong>
              </span>
              {featuredRecipe && (
                <span className="feature-open">
                  <Icon name="diagonal" size={21} />
                </span>
              )}
            </span>
          </button>
        </section>
        <section
          id="toolkit"
          className="toolkit"
          aria-labelledby="toolkit-title"
        >
          <div className="toolkit-heading">
            <h2 id="toolkit-title">
              Your daily toolkit<span>.</span>
            </h2>
          </div>
          <div className="toolkit-grid">
            {toolkit.map((tool) => {
              const id = `tool-${tool.id}`;
              return (
                <div key={tool.id} className="tool-item">
                  <button
                    type="button"
                    className="tool-card"
                    id={id}
                    aria-labelledby={`${id}-title`}
                    aria-describedby={`${id}-summary`}
                    aria-haspopup="dialog"
                    onClick={() => setActiveTool(tool)}
                  >
                    <span className={`tool-icon tool-${tool.color}`}>
                      <Icon name={tool.icon} size={22} />
                    </span>
                    <Icon name="info" size={16} className="tool-indicator" />
                    <strong id={`${id}-title`}>{tool.title}</strong>
                    <span id={`${id}-summary`} className="tool-description">
                      {tool.detail}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </main>
      <footer className="visitor-footer">
        <Brand />
        <span>Nutrition &amp; fitness in Tunisia.</span>
        <button onClick={() => setMode("login")}>
          Sign in <Icon name="arrow" size={14} />
        </button>
      </footer>
      {activeTool && (
        <Dialog
          show
          title={activeTool.title}
          onHide={() => setActiveTool(null)}
          className="toolkit-preview-modal"
          descriptionId="toolkit-preview-description"
          tapToDismiss
        >
          <div className="toolkit-preview">
            <span className={`tool-icon tool-${activeTool.color}`}>
              <Icon name={activeTool.icon} size={26} />
            </span>
            <p id="toolkit-preview-description">{activeTool.preview}</p>
          </div>
        </Dialog>
      )}
      {mode && (
        <AccountDialog
          mode={mode}
          changeMode={setMode}
          close={() => setMode(null)}
        />
      )}
      {recipeOpen && (
        <Suspense
          fallback={
            <Dialog
              show
              title="Featured recipe"
              onHide={() => setRecipeOpen(false)}
            >
              <p role="status">Opening recipe…</p>
            </Dialog>
          }
        >
          <RecipeDetails
            recipe={featuredRecipe}
            onHide={() => setRecipeOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
