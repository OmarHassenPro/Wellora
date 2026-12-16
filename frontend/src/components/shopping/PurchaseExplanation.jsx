import { niceDate, round } from "../../lib/core";
import "../shared/meal-feedback.css";

export default function PurchaseExplanation({ item, stale, past }) {
  // Older shopping lists may lack a breakdown by meal.
  const uses = item.mealUses ?? [];
  // An empty usage list differs from a missing breakdown on older baskets.
  if (!uses.length && (item.custom || item.purchased || past || item.mealUses))
    return null;
  // Format each contribution in the same unit as the basket requirement.
  const quantity = (amount) => `${round(amount, 2)} ${item.unit}`;
  // Whole packages can leave extra stock after the planned meals.
  const spare =
    item.purchased || item.missing
      ? 0
      : (item.purchaseQuantity ?? 0) - (item.needed ?? 0);

  return (
    <details className="purchase-explanation">
      <summary>Which meals use this?</summary>
      {/* A stale basket cannot reliably attribute its quantities to the current plan. */}
      {stale || !uses.length ? (
        <p className="muted">
          Refresh from plan to update the meal and quantity breakdown.
        </p>
      ) : (
        <>
          {item.purchased && (
            <p className="muted">Upcoming meals that use this ingredient</p>
          )}
          <ul>
            {uses.map((use) => (
              <li key={use.id}>
                <span>
                  <strong>{use.name}</strong>
                  <small>
                    {niceDate(use.date, { weekday: "short" })} · {use.slot}
                  </small>
                </span>
                <span>
                  {quantity(use.required)} for this meal
                  <small>
                    {[
                      [use.pantry, "from pantry"],
                      [use.purchased, "already bought"],
                      [use.toBuy, "to buy"],
                    ]
                      .filter(([amount]) => amount > 0)
                      .map(([amount, label]) => `${quantity(amount)} ${label}`)
                      .join(" · ")}
                  </small>
                </span>
              </li>
            ))}
          </ul>
          {spare >= 0.01 && (
            <p className="purchase-leftover">
              <strong>{quantity(spare)}</strong> left after these meals if you
              buy the suggested amount.
            </p>
          )}
        </>
      )}
    </details>
  );
}
