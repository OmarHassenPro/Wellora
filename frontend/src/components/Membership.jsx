import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useApp } from "../context/AppContext";
import { proPlans } from "../data/plans";
import { Dialog, Field, Icon, Pill } from "./UI";

export default function Membership() {
  const { user, mutate, notify } = useApp();
  const { hash } = useLocation();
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
  const section = useRef(null);
  useEffect(() => {
    if (hash === "#membership") section.current?.focus();
  }, [hash]);

  function close() {
    if (busy) return;
    setOpen(false);
    setCheckout(false);
    setError("");
    setName("");
    setEmail("");
  }

  async function simulate(event) {
    event.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    setError("");
    try {
      await mutate("/billing/simulate", { plan: selected });
      close();
      notify("Wellora Pro activated with a simulated payment.");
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
      ref={section}
      tabIndex={-1}
    >
      <div>
        <h2>Your plan</h2>
        <Pill>{isPro ? `Pro · ${proPlans[plan].label}` : "Free"}</Pill>
        <p>
          {isPro
            ? expiresAt
              ? `Simulated access until ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(expiresAt))}.`
              : "Lifetime access from a simulated payment."
            : "Recipes, planning, shopping, activity and regular Coach chat."}
        </p>
      </div>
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
          title={checkout ? "Simulated checkout" : "Wellora Pro"}
          wide
        >
          {checkout ? (
            <form className="membership-checkout" onSubmit={simulate}>
              <p className="membership-notice">
                Practice checkout. No charge or real card details.
              </p>
              <div className="membership-order">
                <span>{chosenPlan.label} Pro</span>
                <strong>
                  {chosenPlan.price} <small>USD · {chosenPlan.interval}</small>
                </strong>
              </div>
              <Field
                label="Fictional billing name"
                name="demo-billing-name"
                value={name}
                placeholder="e.g. Alex Sample"
                autoComplete="off"
                maxLength={80}
                required
                onChange={(event) => setName(event.target.value)}
              />
              <Field
                label="Fictional billing email"
                name="demo-billing-email"
                value={email}
                placeholder="e.g. alex@example.test"
                type="email"
                autoComplete="off"
                pattern=".+@.+\.test"
                title="Use an address ending in .test"
                required
                onChange={(event) => setEmail(event.target.value)}
              />
              <div className="membership-test-card">
                <Icon name="wallet" size={20} />
                <span>Test card</span>
                <strong>•••• 4242</strong>
              </div>
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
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
                    ? "Activating…"
                    : `Simulate payment of ${chosenPlan.price}`}
                </button>
              </div>
            </form>
          ) : (
            <div className="membership-options">
              <div className="membership-hero">
                <img
                  src="/brand/coach-panda.webp"
                  alt=""
                  width="68"
                  height="68"
                />
                <div>
                  <h3>More room for your routine</h3>
                  <p>
                    Up to twice the daily AI requests and meal estimates from
                    photos when available.
                  </p>
                </div>
              </div>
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
                  Switch to a personal member account to try checkout.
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
                  Try simulated checkout <Icon name="arrow" size={16} />
                </button>
              </div>
            </div>
          )}
        </Dialog>
      )}
    </section>
  );
}
