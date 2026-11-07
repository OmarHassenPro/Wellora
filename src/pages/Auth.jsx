import { useCallback, useState } from "react";
import { Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Brand, Dialog, Field, Icon, Intro } from "../components/UI";
import ThemeControl from "../components/ThemeControl";
import { RecipeDetails } from "../components/RecipeDetails";
import { recipes } from "../data/catalog";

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
    title: "Fitness tracker",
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
const featuredRecipe = recipes.find(
  (recipe) => recipe.id === "harissa-couscous",
);

function AccountDialog({ mode, changeMode, close }) {
  const { login, register } = useApp();
  const [values, setValues] = useState({
    firstName: "",
    lastName: "",
    email: "",
    password: "",
  });
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const signingUp = mode === "register";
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
      const message = signingUp
        ? await register(values)
        : await login(values.email, values.password);
      if (message) setError(message);
    } catch {
      setError(
        "Could not open this profile. Try again in this browser on localhost.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      show
      onHide={close}
      title={signingUp ? "Create your account" : "Welcome back"}
    >
      <form className="account-form" onSubmit={submit}>
        <p>
          Use a practice password for this browser-local demo. For adults 18+.
        </p>
        {signingUp && (
          <div className="form-grid">
            <Field
              label="First name"
              autoComplete="given-name"
              maxLength={40}
              {...fieldProps("firstName")}
            />
            <Field
              label="Last name"
              autoComplete="family-name"
              maxLength={40}
              {...fieldProps("lastName")}
            />
          </div>
        )}
        <Field
          label={signingUp ? "Email address" : "Email or username"}
          type={signingUp ? "email" : "text"}
          autoComplete="username"
          maxLength={100}
          placeholder="you@example.com"
          {...fieldProps("email")}
        />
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
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="landing-primary account-submit" disabled={busy}>
          {busy ? "Please wait…" : signingUp ? "Create account" : "Sign in"}{" "}
          <Icon name="arrow" size={17} />
        </button>
        <p className="account-switch">
          {signingUp ? "Already have an account?" : "New to Wellora?"}{" "}
          <button
            type="button"
            onClick={() => {
              setError("");
              setShowPassword(false);
              setValues((v) => ({ ...v, password: "" }));
              changeMode(signingUp ? "login" : "register");
            }}
          >
            {signingUp ? "Sign in" : "Create an account"}
          </button>
        </p>
        {import.meta.env.DEV && !signingUp && (
          <details className="admin-hint">
            <summary>Development administrator</summary>
            <p>
              admin@wellora.com
              <br />
              Practice password <strong>12345678</strong>
            </p>
          </details>
        )}
      </form>
    </Dialog>
  );
}

export default function Auth() {
  const { user, explore, toast } = useApp();
  const [demoPath, setDemoPath] = useState("/today");
  const [mode, setMode] = useState(null);
  const [recipeOpen, setRecipeOpen] = useState(false);
  const [intro, setIntro] = useState(() => {
    try {
      return (
        !localStorage.getItem("wellora-intro-v2") &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      );
    } catch {
      return false;
    }
  });
  const closeIntro = useCallback(() => {
    try {
      localStorage.setItem("wellora-intro-v2", "1");
    } catch {}
    setIntro(false);
  }, []);
  const [toolkitActive, setToolkitActive] = useState(false);
  if (user)
    return (
      <Navigate
        to={
          user.onboarded
            ? user.role === "admin"
              ? "/admin"
              : user.id === "demo"
                ? demoPath
                : "/today"
            : "/onboarding"
        }
        replace
      />
    );
  function openDemo(path = "/today") {
    setDemoPath(path);
    explore();
  }
  function showSection(id) {
    setToolkitActive(id === "toolkit");
    document
      .getElementById(id)
      ?.scrollIntoView({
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
          <nav className="visitor-links" aria-label="Explore Wellora">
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
            <button onClick={() => setRecipeOpen(true)}>Featured recipe</button>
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
              <button className="landing-secondary" onClick={() => openDemo()}>
                <Icon name="explore" size={15} /> Explore demo
              </button>
            </div>
            <div className="hero-location">
              <Icon name="pin" size={15} /> Tunisia <span /> For adults 18+
            </div>
          </div>
          <button
            className="recipe-feature"
            onClick={() => setRecipeOpen(true)}
            aria-label={`View recipe for ${featuredRecipe.name}`}
          >
            <img
              src="/editorial/couscous.webp"
              fetchPriority="high"
              width="1402"
              height="1122"
              alt="A ceramic bowl of couscous with chickpeas, harissa, vegetables, and lemon"
            />
            <span className="feature-badge">
              <Icon name="book" size={14} /> FROM THE RECIPE BOX
            </span>
            <span className="feature-caption">
              <span>
                <small>
                  <Icon name="clock" size={14} /> {featuredRecipe.time} min{" "}
                  <i /> Lunch
                </small>
                <strong>{featuredRecipe.name}</strong>
              </span>
              <span className="feature-open">
                <Icon name="diagonal" size={21} />
              </span>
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
            <button onClick={() => openDemo()}>
              Explore the demo <Icon name="arrow" size={16} />
            </button>
          </div>
          <div className="toolkit-grid">
            {toolkit.map((tool) => (
              <button
                className="tool-card"
                key={tool.to}
                onClick={() => openDemo(tool.to)}
                aria-label={`Explore ${tool.title} in the demo`}
              >
                <span className={`tool-icon tool-${tool.color}`}>
                  <Icon name={tool.icon} size={22} />
                </span>
                <Icon className="tool-arrow" name="diagonal" size={17} />
                <strong>{tool.title}</strong>
                <span className="tool-description">{tool.detail}</span>
              </button>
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
      {toast && (
        <div className="toast-message" role="status">
          {toast.message}
        </div>
      )}
    </div>
  );
}
