import { useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useApp } from "../../context/AppContext";
import {
  billingPrice,
  proPlans,
  spreadsheetExportMillimes,
  usernameChangeMillimes,
  yearlySavings,
} from "../../data/plans";
import { Dialog, Icon, Panda, PremiumBadge } from "../shared/UI";

import CancelMembership from "./CancelMembership";

const featureLinks = {
  "/recipes": "Back to Recipes",
  "/coach": "Back to Coach",
  "/planner": "Back to Planner",
  "/food-log": "Back to Food log",
};

function BillingOptions({ selected, onSelect }) {
  return (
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
              onChange={() => onSelect(id)}
            />
            <b>{option.label}</b>
            <strong className="membership-price">
              {billingPrice(option.amountMillimes)}
            </strong>
            <small className="membership-period">
              {id === "yearly" && yearlySavings > 0 ? (
                <>
                  <span className="membership-savings">
                    Save {billingPrice(yearlySavings)}
                  </span>
                  <span className="visually-hidden">
                    {" "}compared with twelve monthly payments
                  </span>
                </>
              ) : (
                option.interval
              )}
            </small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export default function Membership() {
  const { user, mutate, notify } = useApp();
  const { state } = useLocation();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState("yearly");
  const [checkout, setCheckout] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cancellation, setCancellation] = useState(null);
  const { tier, plan, expiresAt, autoRenew } = user.membership || {
    tier: "free",
  };
  const isPro = tier === "pro";
  const endDate =
    expiresAt &&
    new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(
      new Date(expiresAt),
    );
  const renewalNote =
    selected === "lifetime"
      ? "One payment for lifetime access."
      : "Renews automatically. Cancel anytime in My plan.";
  const chosenPlan = proPlans[selected];
  const selectedPrice = billingPrice(chosenPlan.amountMillimes);
  const renewalPrice = autoRenew && billingPrice(proPlans[plan].amountMillimes);
  const returnTo = state?.returnTo;
  const section = useRef(null);
  function close() {
    if (busy) return;
    setOpen(false);
    setCheckout(false);
    setError("");
  }

  async function confirmPayment(event) {
    event.preventDefault();
    if (busy) return;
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
      <div className="plan-detail-header">
        <div>
          <div className="membership-heading">
            <h2 id="membership-title">
              {isPro ? "Wellora Pro" : "Wellora Free"}
            </h2>
            {isPro && (
              <PremiumBadge>{`Pro · ${proPlans[plan].label}`}</PremiumBadge>
            )}
          </div>
          <p>
            {isPro
              ? "You have the full recipe collection, AI photo estimates and open-ended AI chat."
              : "Plan meals, track progress and try Coach’s guided questions."}
          </p>
        </div>
        <Panda expression="happy" size={84} />
      </div>
      <dl className="plan-detail-facts">
        <div>
          <dt>Billing period</dt>
          <dd>{isPro ? proPlans[plan].label : "Free"}</dd>
        </div>
        <div>
          <dt>{autoRenew ? "Next renewal" : "Access expires"}</dt>
          <dd>{endDate || "No expiry"}</dd>
        </div>
        <div>
          <dt>{autoRenew ? "Renewal price" : "Automatic renewal"}</dt>
          <dd>
            {autoRenew
              ? renewalPrice
              : isPro && endDate
                ? "Off"
                : "None"}
          </dd>
        </div>
      </dl>
      {isPro ? (
        <div className="plan-detail-management">
          <h3>Manage subscription</h3>
          <p>
            {autoRenew
              ? `Renews on ${endDate} at ${renewalPrice}. Cancel renewal anytime and keep Pro through that date.`
              : endDate
                ? `Renewal is off. Pro expires on ${endDate}.`
                : "Lifetime access is active."}
          </p>
          <div className="plan-manage-actions">
            {autoRenew && (
              <button
                type="button"
                onClick={() =>
                  setCancellation({ action: "stop-renewal", plan, endDate })
                }
              >
                Cancel automatic renewal
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setCancellation({ action: "end-now", plan, endDate })
              }
            >
              Cancel subscription
            </button>
          </div>
          {Object.hasOwn(featureLinks, returnTo) && (
            <Link className="btn-primary premium-button" to={returnTo}>
              {featureLinks[returnTo]} <Icon name="arrow" size={16} />
            </Link>
          )}
        </div>
      ) : (
        <div className="plan-detail-management plan-upgrade">
          <div>
            <h3>Explore what Pro adds</h3>
            <p>
              Get 350 more recipes, ask Coach your own questions and log meals
              from a photo.
            </p>
          </div>
          <button
            type="button"
            className="btn-primary premium-button"
            onClick={() => setOpen(true)}
          >
            <Icon name="spark" size={18} /> Explore Pro
          </button>
        </div>
      )}
      {user.demo && (
        <p className="form-hint plan-shared-note">
          Subscription changes apply to everyone using this shared demo account.
        </p>
      )}
      {cancellation && (
        <CancelMembership
          request={cancellation}
          onClose={() => {
            setCancellation(null);
            section.current?.focus();
          }}
        />
      )}
      {open && !isPro && (
        <Dialog
          show
          onHide={close}
          title={checkout ? "Review your order" : "Compare plans"}
          wide={!checkout}
          scrollable
          className={
            checkout
              ? "membership-modal"
              : "membership-modal membership-modal-compare"
          }
        >
          {checkout ? (
            <form className="membership-checkout" onSubmit={confirmPayment}>
              <div className="membership-order">
                <span>
                  <PremiumBadge>Wellora Pro</PremiumBadge>
                  <small>{chosenPlan.label} membership</small>
                </span>
                <span className="order-total">
                  <strong>{selectedPrice}</strong>
                  <small>{chosenPlan.interval}</small>
                </span>
              </div>
              <p className="order-renewal">
                <Icon name="calendar" size={17} /> {renewalNote}
              </p>
              <p className="membership-fine-print">
                No payment is collected in this demo checkout.
              </p>
              {error && (
                <p role="alert" className="form-error">
                  {error}
                </p>
              )}
              <div className="dialog-actions">
                <button
                  autoFocus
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
                <button className="btn-primary premium-button" disabled={busy}>
                  {busy ? "Activating Pro…" : "Activate Pro"}
                </button>
              </div>
            </form>
          ) : (
            <div className="membership-options">
              <div className="membership-comparison-content">
                <div className="compare-intro">
                  <div>
                    <p className="compare-pro-label">
                      <Icon name="spark" size={15} /> Wellora Pro
                    </p>
                    <h3>
                      Ask <em>AI</em>. Cook something new.
                    </h3>
                    <p>
                      Explore 350 more recipes and estimate calories from a photo.
                    </p>
                  </div>
                  <Panda expression="happy" size={76} />
                </div>
                <BillingOptions selected={selected} onSelect={setSelected} />
                <table
                  className="plan-matrix"
                  aria-label="Compare Free and Pro features"
                >
                  <thead>
                    <tr>
                      <th scope="col">Included features</th>
                      <th scope="col">
                        Free <small>· {billingPrice(0)}</small>
                      </th>
                      <th scope="col">
                        <Icon name="spark" size={15} /> Pro
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      [
                        "Wellness Coach",
                        "18 guided questions",
                        <strong>Open-ended AI chat</strong>,
                      ],
                      [
                        "Food log",
                        "Manual entry",
                        <strong>
                          AI estimates calories and macros from photos
                        </strong>,
                      ],
                      [
                        "Recipe collection",
                        "150 recipes",
                        <strong>350 more unique recipes</strong>,
                      ],
                      [
                        "Cook with a recipe",
                        "Step-by-step cooking",
                        <strong>Immersive mode with multiple timers</strong>,
                      ],
                      [
                        "Recipe customization",
                        "Original recipes",
                        <strong>
                          AI ingredient swaps and personal variations
                        </strong>,
                      ],
                      ["Weekly plans & shopping lists", "Included", "Included"],
                      [
                        "Username changes",
                        `First free, then ${billingPrice(usernameChangeMillimes)}`,
                        <strong>One free every seven days</strong>,
                      ],
                      [
                        "CSV & Excel exports",
                        `${billingPrice(spreadsheetExportMillimes)} unlock`,
                        "Included",
                      ],
                    ].map(([feature, free, premium]) => (
                      <tr key={feature}>
                        <th scope="row">{feature}</th>
                        <td>{free}</td>
                        <td>{premium}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="dialog-actions compare-actions">
                <div
                  className="compare-terms"
                  aria-live="polite"
                  aria-atomic="true"
                >
                  <strong key={selected}>
                    {chosenPlan.label} · {selectedPrice}
                  </strong>
                  <p>{renewalNote}</p>
                  {!user.simulatedCheckout && (
                    <p>
                      {user.role === "admin"
                        ? "Use a personal member account to check out."
                        : "Checkout is currently unavailable."}
                    </p>
                  )}
                </div>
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
