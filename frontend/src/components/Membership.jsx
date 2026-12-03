import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { proPlans } from "../data/plans";
import { Dialog, Field, Icon, Panda, Pill, PremiumBadge } from "./UI";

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
      className={`panel membership-panel${isPro ? " membership-panel-active" : ""}`}
      id="membership"
      aria-labelledby="membership-title"
      ref={section}
      tabIndex={-1}
    >
      <div className="membership-summary">
        <div className="membership-summary-panda">
          <Panda expression="happy" size={55} />
        </div>
        <div>
          <div className="membership-heading">
            <h2 id="membership-title">Your plan</h2>
            {isPro ? (
              <PremiumBadge>{`Pro · ${proPlans[plan].label}`}</PremiumBadge>
            ) : (
              <Pill>Free</Pill>
            )}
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
        <Link className="btn-primary premium-button" to={returnTo}>
          {featureLinks[returnTo]} <Icon name="arrow" size={16} />
        </Link>
      )}
      {!isPro && (
        <button
          type="button"
          className="btn-primary premium-button"
          onClick={() => setOpen(true)}
        >
          <Icon name="spark" size={18} /> Explore Pro
        </button>
      )}
      {open && !isPro && (
        <Dialog
          show
          onHide={close}
          title={checkout ? "Payment" : "Compare plans"}
          wide
          scrollable
          className="membership-modal"
        >
          {checkout ? (
            <form className="membership-checkout" onSubmit={confirmPayment}>
              <div className="membership-order">
                <span>
                  <PremiumBadge>Wellora Pro</PremiumBadge>
                  <small>
                    {chosenPlan.label} membership · {chosenPlan.interval}
                  </small>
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
                  Change plan
                </button>
                <button
                  className="btn-primary premium-button"
                  disabled={busy || !name.trim()}
                >
                  {busy
                    ? "Activating Pro…"
                    : `Confirm payment of ${chosenPlan.price}`}
                </button>
              </div>
            </form>
          ) : (
            <div className="membership-options">
              <div className="plan-comparison">
                <section className="plan-overview">
                  <header>
                    <h3>Free</h3>
                    <span className="current-plan-label">Current plan</span>
                  </header>
                  <p className="plan-price">$0</p>
                  <ul>
                    <li>
                      <Icon name="calendar" size={17} /> Weekly meal plans and
                      shopping lists
                    </li>
                    <li>
                      <Icon name="food" size={17} /> Free recipes and manual
                      food logging
                    </li>
                    <li>
                      <Icon name="spark" size={17} /> Suggested Coach questions
                    </li>
                  </ul>
                </section>
                <section className="plan-overview plan-overview-pro">
                  <header>
                    <h3>Wellora Pro</h3>
                    <Panda expression="happy" size={48} />
                  </header>
                  <p className="plan-price">
                    {chosenPlan.price}{" "}
                    <small>USD · {chosenPlan.interval}</small>
                  </p>
                  <ul>
                    <li>
                      <Icon name="book" size={17} /> Everything in Free and the
                      full recipe collection
                    </li>
                    <li>
                      <Icon name="spark" size={17} /> Coach conversations and up
                      to twice the AI allowance
                    </li>
                    <li>
                      <Icon name="camera" size={17} /> Meal photo estimates and
                      spreadsheet exports
                    </li>
                  </ul>
                </section>
              </div>
              <fieldset className="membership-plan-picker">
                <legend>Choose your Pro billing period</legend>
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
                      <span className="membership-price">
                        <strong>{option.price}</strong> <small>USD</small>
                      </span>
                      <small className="membership-period">
                        {option.interval}
                      </small>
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
                  className="btn-primary premium-button"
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
