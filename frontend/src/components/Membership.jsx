import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { proPlans } from "../data/plans";
import { Dialog, Field, Icon, Panda, Pill } from "./UI";

const featureLinks = {
  "/recipes": "Back to Recipes",
  "/coach": "Back to Coach",
  "/planner": "Back to Planner",
  "/food-log": "Back to Food log",
};

export default function Membership() {
  const { user, mutate, notify } = useApp();
  const { hash, state } = useLocation();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("yearly");
  const [checkout, setCheckout] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { tier, plan, expiresAt } = user.membership || { tier: "free" };
  const isPro = tier === "pro";
  const chosenPlan = proPlans[selected];
  const returnTo = state?.returnTo;
  const section = useRef(null);
  const previousTier = useRef(tier);
  useEffect(() => {
    if (hash === "#membership") section.current?.focus();
  }, [hash]);
  useEffect(() => {
    if (previousTier.current === "free" && tier === "pro") {
      section.current?.focus();
    }
    previousTier.current = tier;
  }, [tier]);

  function close() {
    if (busy) return;
    setOpen(false);
    setCheckout(false);
    setError("");
    setName("");
    setEmail("");
  }

  async function confirmPayment(event) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await mutate("/billing/simulate", { plan: selected });
      close();
      notify("Wellora Pro is active.");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel membership-panel"
      id="membership"
      aria-labelledby="membership-title"
      ref={section}
      tabIndex={-1}
    >
      <div className="membership-hero">
        <Panda expression="happy" size={64} />
        <div>
          <div className="membership-heading">
            <h2 id="membership-title">Your plan</h2>
            <Pill>{isPro ? `Pro · ${proPlans[plan].label}` : "Free"}</Pill>
          </div>
          <p>
            {isPro
              ? expiresAt
                ? `Your Pro access runs through ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(expiresAt))}.`
                : "Your lifetime Pro membership is active."
              : "Plan meals, price your basket, track activity and choose from Coach’s suggested questions."}
          </p>
        </div>
      </div>
      {isPro && Object.hasOwn(featureLinks, returnTo) && (
        <Link className="btn-primary" to={returnTo}>
          {featureLinks[returnTo]} <Icon name="arrow" size={16} />
        </Link>
      )}
      {!isPro && (
        <button
          type="button"
          className="btn-primary"
          onClick={() => setOpen(true)}
        >
          <Icon name="spark" size={18} /> Explore Pro
        </button>
      )}
      {open && !isPro && (
        <Dialog
          show
          onHide={close}
          title={checkout ? "Payment" : "Wellora Pro"}
          wide
        >
          {checkout ? (
            <form className="membership-checkout" onSubmit={confirmPayment}>
              <div className="membership-order">
                <span>
                  <b>Wellora Pro</b>
                  <small>{chosenPlan.label} membership</small>
                </span>
                <strong>
                  {chosenPlan.price} <small>USD</small>
                </strong>
              </div>
              <h3>Payment method</h3>
              <div className="membership-payment-card">
                <Icon name="wallet" size={21} />
                <span>
                  Card ending in <b>4242</b>
                </span>
                <Icon name="check" size={18} />
              </div>
              <div className="membership-contact">
                <Field
                  label="Billing name"
                  name="demo-billing-name"
                  value={name}
                  placeholder="e.g. Alex Sample"
                  autoComplete="off"
                  maxLength={80}
                  required
                  onChange={(event) => setName(event.target.value)}
                />
                <Field
                  label="Billing email"
                  name="demo-billing-email"
                  value={email}
                  placeholder="e.g. alex@example.test"
                  type="email"
                  autoComplete="off"
                  required
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
              <p className="membership-payment-note">
                <Icon name="info" size={16} /> No charge will be made.
              </p>
              <div className="dialog-actions">
                <button
                  type="button"
                  className="btn-soft"
                  disabled={busy}
                  onClick={() => {
                    setCheckout(false);
                    setError("");
                  }}
                >
                  Back
                </button>
                <button className="btn-primary" disabled={busy || !name.trim()}>
                  {busy
                    ? "Activating Pro…"
                    : `Confirm payment of ${chosenPlan.price}`}
                </button>
              </div>
            </form>
          ) : (
            <div className="membership-options">
              <div className="membership-hero">
                <Panda expression="happy" size={68} />
                <div>
                  <h3>What Pro adds</h3>
                  <p>Up to twice your daily AI allowance.</p>
                </div>
              </div>
              <ul className="membership-benefits">
                <li>
                  <Icon name="book" size={18} />
                  <span>Cook all 300 recipes, including 200 Pro recipes.</span>
                </li>
                <li>
                  <Icon name="spark" size={18} />
                  <span>Ask Coach your own questions and follow up.</span>
                </li>
                <li>
                  <Icon name="calendar" size={18} />
                  <span>
                    Generate a weekly meal plan using your grocery budget.
                  </span>
                </li>
                <li>
                  <Panda expression="thinking" size={25} />
                  <span>Estimate calories and macros from a meal photo.</span>
                </li>
                <li>
                  <Icon name="download" size={18} />
                  <span>Export your account data as CSV or Excel.</span>
                </li>
              </ul>
              <fieldset className="membership-plan-picker">
                <legend>Choose a plan</legend>
                <div className="membership-choices">
                  {Object.entries(proPlans).map(([id, option]) => (
                    <label className="membership-choice" key={id}>
                      <input
                        type="radio"
                        name="pro-plan"
                        value={id}
                        checked={selected === id}
                        onChange={() => setSelected(id)}
                      />
                      <b>{option.label}</b>
                      <strong>{option.price}</strong>
                      <small>USD · {option.interval}</small>
                    </label>
                  ))}
                </div>
              </fieldset>
              {!user.simulatedCheckout && (
                <p className="membership-notice">
                  {user.demo || user.role === "admin"
                    ? "Use a personal member account to check out."
                    : "Checkout is currently unavailable."}
                </p>
              )}
              <div className="dialog-actions">
                <button type="button" className="btn-soft" onClick={close}>
                  Keep Free
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!user.simulatedCheckout}
                  onClick={() => setCheckout(true)}
                >
                  Continue to checkout <Icon name="arrow" size={16} />
                </button>
              </div>
            </div>
          )}
        </Dialog>
      )}
    </section>
  );
}
