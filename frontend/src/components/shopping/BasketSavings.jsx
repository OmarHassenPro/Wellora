import IngredientEmoji from "../shared/IngredientEmoji";
import { Link } from "react-router-dom";
import { money } from "../../lib/core";
import { Dialog, Icon, WorkingStatus } from "../shared/UI";

export default function BasketSavings({
  list,
  error,
  busy,
  onClose,
  onSelect,
}) {
  const { total } = list.totals;
  // Only existing basket lines can produce a proposed product swap.
  const offers = list.items
    // Each basket row contributes at most one suggested swap.
    .flatMap((item) => {
      // Skip settled purchases and rows without a usable comparison price.
      if (
        item.purchased ||
        item.missing ||
        !item.count ||
        item.subtotal == null
      )
        return [];
      // Compare full package costs for the required quantity.
      const alternative = (item.options ?? [])
        .filter(
          (option) =>
            // Exclude the product already in the basket.
            option.productId !== item.productId &&
            option.subtotal != null &&
            option.subtotal < item.subtotal,
        )
        // Pick the cheapest eligible alternative for this item.
        .sort((a, b) => a.subtotal - b.subtotal)[0];
      // Keep the original item alongside its replacement for the selection callback.
      return alternative
        ? [{ item, alternative, savings: item.subtotal - alternative.subtotal }]
        : [];
    })
    // Show the largest cash saving first.
    .sort((a, b) => b.savings - a.savings);

  return (
    <Dialog
      show
      onHide={() => !busy && onClose()}
      title="Cheaper packages"
      wide
      scrollable
    >
      <p>
        Compare reviewed packages that cover the same remaining ingredient
        quantity. Choose which changes to apply.
      </p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {busy && <WorkingStatus>Updating your checkout estimate…</WorkingStatus>}
      {offers.length ? (
        <ul className="basket-savings">
          {offers.map(({ item, alternative, savings }) => {
            // Weighted alternatives use a measured amount instead of an integer package count.
            const byWeight = alternative.priceDetails?.sale === "by-weight";
            // A cheaper item cannot resolve missing prices elsewhere.
            const after = total == null ? null : total - savings;
            return (
              <li key={item.id}>
                <div>
                  <strong><IngredientEmoji item={item} />{item.ingredientName || item.name}</strong>
                  <p>
                    {alternative.name} · {alternative.store} ·{" "}
                    {byWeight
                      ? `${alternative.count} g`
                      : `${alternative.count} × ${alternative.packageSize} ${alternative.unit}`}
                  </p>
                  <p>
                    <s>{money(item.subtotal)}</s> →{" "}
                    {money(alternative.subtotal)} ·{" "}
                    <strong>Save {money(savings)}</strong>
                  </p>
                  {after != null && (
                    <small>
                      Estimated basket {money(after)} ·{" "}
                      {after <= list.budget
                        ? `${money(list.budget - after)} remaining`
                        : `${money(after - list.budget)} over budget`}
                    </small>
                  )}
                </div>
                <button
                  className="btn-soft"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onSelect({
                      // Pass the original line ID so the parent can update the correct purchase.
                      id: item.id,
                      // Use the replacement pack count because pack sizes may differ.
                      count: alternative.count,
                      productId: alternative.productId,
                    })
                  }
                >
                  Choose package <Icon name="arrow" size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="note-box">
          No cheaper reviewed packages are available for these quantities at
          your selected stores.
        </p>
      )}
      <p className="form-hint">
        <Link to="/planner" state={{ date: list.week }}>
          Compare cheaper meal swaps in the planner
        </Link>
      </p>
    </Dialog>
  );
}
