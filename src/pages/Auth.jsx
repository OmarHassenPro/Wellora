import { useCallback, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Brand, Dialog, Field, Icon, Intro } from "../components/UI";
import ThemeControl from "../components/ThemeControl";
import { RecipeDetails } from "../components/RecipeDetails";
import { api, post } from "../lib/api";

const couscousTitle = "Tunisian Roasted Pumpkin Chickpea Couscous";

const toolkit = [
  {
    title: "Meal planner",
    icon: "food",
    color: "ochre",
    to: "/planner",
    detail:
      "Build your week around local recipes and portions that fit your goals.",
  },
  {
    title: "Shopping & pantry",
    icon: "bag",
    color: "sage",
    to: "/shopping",
    detail: "Plan your basket in TND and use what you already have at home.",
  },
  {
    title: "Activity tracker",
    icon: "steps",
    color: "clay",
    to: "/activity",
    detail:
      "Log your steps, record activities, and review estimated calories burned.",
  },
  {
    title: "Progress journal",
    icon: "chart",
    color: "slate",
    to: "/progress",
    detail: "See your weight trend and keep a record of your check-ins.",
  },
];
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
  const signingUp = mode === "register";
  const recovery = mode === "recover";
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
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (recovery)
        setMessage(
          (await post("/auth/forgot-password", { email: values.email }))
            .message,
        );
      else if (signingUp) await register(values);
      else
        await login({
          identifier: values.identifier,
          password: values.password,
          remember: values.remember,
        });
    } catch (error) {
      setError(error.message);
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
              maxLength={40}
              {...fieldProps("firstName")}
            />
            <Field
              label="Username"
              autoComplete="username"
              minLength={3}
              maxLength={30}
              {...fieldProps("username")}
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
        <button className="landing-primary account-submit" disabled={busy}>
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
            <summary>Classroom sign-in</summary>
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
  const { user, storageError } = useApp();
  const [mode, setMode] = useState(null);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [featuredRecipe, setFeaturedRecipe] = useState(null);
  const [intro, setIntro] = useState(
    () =>
      !user && !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const closeIntro = useCallback(() => setIntro(false), []);
  const [toolkitActive, setToolkitActive] = useState(false);
  useEffect(() => {
    if (user) return;
    const controller = new AbortController();
    api("/catalogue/featured", { signal: controller.signal })
      .then(({ recipe }) => setFeaturedRecipe(recipe))
      .catch(() => {});
    return () => controller.abort();
  }, [user?.id]);
  if (user)
    return (
      <Navigate to={user.role === "admin" ? "/admin" : "/today"} replace />
    );
  function showSection(id) {
    setToolkitActive(id === "toolkit");
    document.getElementById(id)?.scrollIntoView({
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }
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
            onClick={() => showSection("overview")}
          >
            <Brand />
          </button>
          <nav className="visitor-links" aria-label="Welcome navigation">
            <button
              className={!toolkitActive ? "current" : ""}
              onClick={() => showSection("overview")}
            >
              Overview
            </button>
            <button
              className={toolkitActive ? "current" : ""}
              onClick={() => showSection("toolkit")}
            >
              The toolkit
            </button>
            {featuredRecipe && (
              <button onClick={() => setRecipeOpen(true)}>
                Featured recipe
              </button>
            )}
          </nav>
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
          <p className="alert-banner" role="alert">
            {storageError}
          </p>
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
              <Icon name="pin" size={15} /> Tunisia <span /> For adults 18+
            </div>
          </div>
          <button
            className="recipe-feature"
            onClick={() => featuredRecipe && setRecipeOpen(true)}
            disabled={!featuredRecipe}
            aria-label={
              featuredRecipe
                ? `View recipe for ${featuredRecipe.name}`
                : couscousTitle
            }
          >
            <img
              src="/editorial/couscous.webp"
              fetchPriority="high"
              width="1402"
              height="1122"
              alt="A bowl of couscous with chickpeas, vegetables and a lemon wedge"
            />
            <span className="feature-badge">
              <Icon name="book" size={14} /> FROM THE RECIPE BOX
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
                <strong>{featuredRecipe?.name || couscousTitle}</strong>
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
            {toolkit.map((tool) => (
              <article className="tool-card" key={tool.to}>
                <span className={`tool-icon tool-${tool.color}`}>
                  <Icon name={tool.icon} size={22} />
                </span>
                <strong>{tool.title}</strong>
                <span className="tool-description">{tool.detail}</span>
              </article>
            ))}
          </div>
        </section>
      </main>
      <footer className="visitor-footer">
        <Brand />
        <span>Nutrition &amp; fitness for adults in Tunisia.</span>
        <button onClick={() => setMode("login")}>
          Sign in <Icon name="arrow" size={14} />
        </button>
      </footer>
      {mode && (
        <AccountDialog
          mode={mode}
          changeMode={setMode}
          close={() => setMode(null)}
        />
      )}
      {recipeOpen && (
        <RecipeDetails
          recipe={featuredRecipe}
          onHide={() => setRecipeOpen(false)}
        />
      )}
    </div>
  );
}
