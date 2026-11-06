import { useCallback, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { Brand, Field, Icon, Intro } from "../components/UI";
export default function Auth() {
  const { user, login, register, explore } = useApp(),
    navigate = useNavigate();
  const [mode, setMode] = useState("login"),
    [values, setValues] = useState({
      firstName: "",
      lastName: "",
      email: "",
      username: "",
      password: "",
    }),
    [error, setError] = useState(""),
    [showPass, setShowPass] = useState(false),
    [intro, setIntro] = useState(
      () => !localStorage.getItem("wellora-intro-seen"),
    );
  const closeIntro = useCallback(() => {
    localStorage.setItem("wellora-intro-seen", "1");
    setIntro(false);
  }, []);
  if (user)
    return (
      <Navigate
        to={
          user.onboarded
            ? user.role === "admin"
              ? "/admin"
              : "/today"
            : "/onboarding"
        }
        replace
      />
    );
  const change = (e) =>
    setValues({ ...values, [e.target.name]: e.target.value });
  function submit(e) {
    e.preventDefault();
    const message =
      mode === "login"
        ? login(values.username, values.password)
        : register(values);
    if (message) setError(message);
    else {
      setValues({ ...values, password: "" });
      navigate(mode === "login" ? "/today" : "/onboarding");
    }
  }
  return (
    <div className="auth-page">
      {intro && <Intro onClose={closeIntro} />}
      <section className="auth-story">
        <Brand large />
        <div className="auth-story-copy">
          <span className="eyebrow">WELLNESS, WITHIN REACH</span>
          <h1>
            Good habits.
            <br />
            Real life.
            <br />
            <em>Your Wellora.</em>
          </h1>
          <p>
            A little structure for your meals.
            <br />A little room for everyday life.
          </p>
        </div>
        <div className="auth-garden" aria-hidden="true">
          <div className="garden-orbit" />
          <span className="garden-bowl">🥗</span>
          <span className="garden-tomato">🍅</span>
          <span className="garden-lemon">🍋</span>
          <span className="garden-leaf">🌿</span>
          <div className="garden-note">
            <Icon name="check" /> Small steps. Lasting habits.
          </div>
        </div>
        <p className="auth-origin">Rooted in Tunisia. Made for you. 🇹🇳</p>
      </section>
      <section className="auth-form-panel">
        <div className="auth-form-wrap">
          <span className="pill">YOUR EVERYDAY WELLNESS COMPANION</span>
          <h2>{mode === "login" ? "Welcome back." : "Let’s grow together."}</h2>
          <p>
            {mode === "login"
              ? "Your next good habit is waiting for you."
              : "Make space for a healthier everyday."}
          </p>
          <div className="segmented">
            <button
              className={mode === "login" ? "selected" : ""}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Sign in
            </button>
            <button
              className={mode === "register" ? "selected" : ""}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              Create an account
            </button>
          </div>
          <form onSubmit={submit}>
            {mode === "register" && (
              <div className="form-grid">
                <Field
                  label="First name"
                  name="firstName"
                  value={values.firstName}
                  onChange={change}
                  required
                  maxLength={40}
                />
                <Field
                  label="Last name"
                  name="lastName"
                  value={values.lastName}
                  onChange={change}
                  required
                  maxLength={40}
                />
              </div>
            )}
            <Field
              label="Username"
              name="username"
              placeholder="Your username"
              value={values.username}
              onChange={change}
              required
              minLength={3}
              maxLength={30}
              autoComplete="username"
              pattern={mode === "register" ? "[a-zA-Z0-9_]{3,30}" : undefined}
              hint={
                mode === "register"
                  ? "3–30 letters, numbers or underscores."
                  : undefined
              }
            />
            {mode === "register" && (
              <Field
                label="Email address"
                name="email"
                type="email"
                placeholder="you@example.com"
                value={values.email}
                onChange={change}
                required
                maxLength={100}
              />
            )}
            <div className="password-field">
              <Field
                label="Practice password"
                name="password"
                type={showPass ? "text" : "password"}
                placeholder="At least 8 characters"
                value={values.password}
                onChange={change}
                required
                minLength={8}
                maxLength={128}
              />
              <button
                type="button"
                className="text-button"
                onClick={() => setShowPass(!showPass)}
              >
                {showPass ? "Hide" : "Show"}
              </button>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <p className="form-hint">
              <Icon name="info" size={15} /> Demo only. Passwords are not saved.
              Use any 8+ character practice password for a local member profile.
            </p>
            <button className="btn-primary-wide" type="submit">
              {mode === "login"
                ? "Sign in to Wellora"
                : "Create my demo profile"}
              <Icon name="arrow" />
            </button>
          </form>
          <div className="or-divider">
            <span>or take a look around</span>
          </div>
          <button
            className="btn-demo"
            onClick={() => {
              explore();
              navigate("/today");
            }}
          >
            <span>🌱</span>Explore the demo
            <Icon name="arrow" size={18} />
          </button>
          <details className="admin-hint">
            <summary>Administrator demo access</summary>
            <p>
              Username: <strong>admin</strong> (admin@wellora.com also works)
              <br />
              Password: <strong>12345678</strong>
            </p>
          </details>
          <p className="auth-footnote">
            For adults 18+. Your demo stays on this device.
          </p>
        </div>
      </section>
    </div>
  );
}
