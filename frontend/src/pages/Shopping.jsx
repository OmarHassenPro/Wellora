import { ingredientIcon } from "../data/ingredientIcons";
import IngredientEmoji from "../components/shared/IngredientEmoji";
import { useEffect, useState } from "react";
import { Link, NavLink, useSearchParams } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Empty,
  Field,
  Dialog,
  Pill,
  PandaMessage,
  WorkingStatus,
} from "../components/shared/UI";
import { api } from "../lib/api";
import { money, niceDate, round, toMillimes, today, uid } from "../lib/core";
import { exportShopping } from "../lib/exports";
import { openOfflineShopping } from "../lib/offlineShopping";
import BasketSavings from "../components/shopping/BasketSavings";
import PurchaseExplanation from "../components/shopping/PurchaseExplanation";
import {
  priceBasis,
  priceSourceLabel,
  shoppingEstimateStale,
  shoppingIsPast,
} from "../lib/shoppingPrices";
import "./shopping.css";

const stores = ["Carrefour", "Monoprix"];
const sections = [
  { path: "/shopping", name: "Shopping list", icon: "bag" },
  { path: "/pantry", name: "My kitchen", icon: "food" },
  { path: "/groceries", name: "Grocery catalogue", icon: "search" },
];
// Group compatible units to avoid mixing volume and weight.
const unitChoices = { g: ["g", "kg"], ml: ["ml", "l"], piece: ["piece"] };

export default function Shopping({ initialTab = "list" }) {
  const { user, db, mutate, notify } = useApp();
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const busy = Boolean(pending);
  const [approval, setApproval] = useState(false);
  const [search, setSearch] = useState("");
  const [store, setStore] = useState("");
  const [page, setPage] = useState(1);
  const [catalogue, setCatalogue] = useState(null);
  const [catalogueError, setCatalogueError] = useState("");
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  // Retrying the catalogue request should preserve the current search and filters.
  const [catalogueAttempt, setCatalogueAttempt] = useState(0);
  const [params] = useSearchParams();
  // Only interpret product links inside the catalogue tab.
  const productId = initialTab === "catalogue" && params.get("product");
  const [listQuery, setListQuery] = useState("");
  const [remainingOnly, setRemainingOnly] = useState(false);
  const list = user.shopping;
  const query = listQuery.trim().toLocaleLowerCase();
  // Filtering changes the visible rows while totals cover the whole basket.
  const visibleItems = (list?.items || []).filter(
    (item) =>
      (!remainingOnly || !item.purchased) &&
      (!query ||
        // A search can match the ingredient, product label or store.
        [item.ingredientName, item.name, item.store].some((value) =>
          value?.toLocaleLowerCase().includes(query),
        )),
  );
  // Use basket totals even while the visible rows are filtered.
  const totals = list?.totals;
  const past = shoppingIsPast(list);
  // An archived basket should not prompt the member to refresh historical prices.
  const stale = !past && shoppingEstimateStale(list);
  // Only compare a current, complete estimate with the budget.
  const estimate =
    !past && !stale && totals?.total != null ? totals.total : null;
  // Keep unknown costs distinct from a zero balance.
  const difference = estimate === null ? null : list.budget - estimate;
  const budgetStatus =
    difference === null
      ? stale
        ? "Refresh needed"
        : "Estimate incomplete"
      : difference < 0
        ? "Over budget"
        // Warn once the basket reaches 85% of the budget.
        : estimate >= list.budget * 0.85
          ? "Near budget"
          : "Within budget";
  const parts = db.ingredientBases;
  // Resolve the selected base ingredient before offering compatible units.
  const part = parts.find((part) => part.key === dialog?.key);

  // Avoid loading the product catalogue on regular checklist visits.
  useEffect(() => {
    // Avoid fetching product pages from unrelated shopping tabs.
    if (initialTab !== "catalogue") return;
    const controller = new AbortController();
    setCatalogueLoading(true);
    setCatalogueError("");
    const timer = setTimeout(() => {
      // A direct product lookup takes precedence over the broader search filters.
      const query = new URLSearchParams(
        // Direct product links bypass the current filters and pagination.
        productId
          ? { product: productId }
          : {
              q: search,
              store,
              page: String(page),
            },
      );
      api(`/catalogue/products?${query}`, { signal: controller.signal })
        .then(setCatalogue)
        .catch((error) => {
          // Changing the search can cancel a request without a visible error.
          if (error.name !== "AbortError") setCatalogueError(error.message);
        })
        .finally(() => {
          // An older search must not clear the next search's loading state.
          if (!controller.signal.aborted) setCatalogueLoading(false);
        });
    }, 170);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [initialTab, productId, search, store, page, catalogueAttempt]);

  function open(fields) {
    setError("");
    // A new dialog cannot inherit approval from an earlier over-budget change.
    setApproval(false);
    setDialog(fields);
  }
  // Keep feedback and pending state consistent across shopping mutations.
  async function save(path, body, message, close = true) {
    // Clear previous save errors before another attempt.
    setError("");
    setPending("Updating your shopping list…");
    try {
      await mutate(`/shopping${path}`, body);
      if (close) setDialog(null);
      if (message) notify(message);
      // Signal success so callers can finish their own cleanup.
      return true;
    } catch (error) {
      // Keep server feedback available for correction.
      setError(error.message);
      // Show budget approval only when the server reports a shortfall.
      if (error.details?.shortfall) setApproval(true);
      return false;
    } finally {
      setPending("");
    }
  }
  function submit(event) {
    event.preventDefault();
    // Separate display metadata from the fields sent to the API.
    const { type, byWeight, increment, minimum, options, canAdd, ...body } =
      dialog;
    if (type === "pantry") return save("/pantry", body, "Pantry stock saved.");
    if (type === "purchase-all")
      return save("/purchase-all", body, "All remaining purchases recorded.");
    // Purchases need their own receipt details.
    if (type === "purchase")
      return save(
        "/purchase",
        { ...body, actualCost: toMillimes(body.actualCost) },
        "Purchase recorded.",
      );
    if (type === "custom")
      return save(
        "/custom",
        {
          ...body,
          // Keep an unknown price distinct from a price of zero.
          unitPrice: body.unitPrice === "" ? null : toMillimes(body.unitPrice),
        },
        "Shopping item added.",
      );
    if (type === "edit") return save("/item", body, "Shopping item updated.");
    if (type === "store")
      // Refresh the quote when store preferences change.
      return save("/refresh", body, "Store selection updated.");
    if (type === "remove")
      return save("/remove", body, "Shopping list updated.");
    return save("/pantry/remove", body, "Pantry batch removed.");
  }
  function update(key, value) {
    setDialog({ ...dialog, [key]: value });
  }
  // Use the selected export format without changing the saved list.
  async function exportList(type) {
    // Identify the active export format while the file is built.
    setPending(
      type === "pdf" ? "Preparing your PDF…" : "Preparing your spreadsheet…",
    );
    try {
      // Include whether the estimate is historical in the exported list.
      await exportShopping(list, type, past);
    } catch {
      notify("The shopping export could not be created.");
    } finally {
      setPending("");
    }
  }

  // Avoid editing a basket that needs replacement or repricing.
  const refreshFirst = past || stale;
  const refreshButton = (
    <button
      className={refreshFirst ? "btn-primary" : "btn-soft"}
      disabled={busy}
      // Request a fresh estimate for the current shopping list.
      onClick={() =>
        save(
          "/refresh",
          {},
          past
            ? "This week’s shopping list is ready."
            : "Shopping estimate refreshed.",
          false,
        )
      }
    >
      <Icon name="calendar" size={16} />
      {past ? "Start this week’s list" : "Refresh from plan"}
    </button>
  );

  return (
    <>
      <PageHeading
        eyebrow="Groceries"
        title={
          initialTab === "pantry"
            ? "My kitchen"
            : initialTab === "catalogue"
              ? "Grocery catalogue"
              : "Shopping list"
        }
        description={
          initialTab === "pantry"
            ? "Track what you have and its preparation and expiry."
            : initialTab === "catalogue"
              ? "Search the Carrefour and Monoprix source catalogue."
              : "Plan what to buy, use your pantry stock and track what you spend."
        }
      />
      <nav className="grocery-navigation" aria-label="Groceries">
        {sections.map(({ path, name, icon }) => (
          <NavLink key={path} to={path} end>
            <Icon name={icon} size={16} />
            <span>{name}</span>
          </NavLink>
        ))}
      </nav>
      {!dialog && error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {initialTab === "list" && (
        <>
          {refreshFirst && (
            <p className="shopping-week-note" role="status">
              <Icon name="info" size={18} />
              {past
                ? `You’re viewing the week of ${niceDate(list.week)}. Starting this week’s list saves this one in Shopping history.`
                : "Refresh the estimate to include today’s prices, pantry stock and upcoming meals."}
            </p>
          )}
          <div className="action-row shopping-actions mb-3">
            {!past &&
              !stale &&
              list?.items.some(
                (item) => !item.purchased && (item.missing || item.count > 0),
              ) && (
                <button
                  className="btn-primary"
                  disabled={busy}
                  onClick={() =>
                    open({
                      type: "purchase-all",
                      requestId: uid(),
                      addPantry: false,
                      revision: user.revision,
                    })
                  }
                >
                  <Icon name="check" size={16} /> All bought
                </button>
              )}
            {list?.items.length > 0 && (
              <button
                className="btn-soft"
                // Prevent offline preparation from overlapping another basket action.
                disabled={busy}
                onClick={async () => {
                  setPending("Preparing offline checklist…");
                  // Clear validation errors from the previous operation.
                  setError("");
                  try {
                    await openOfflineShopping(user, list);
                  } catch (err) {
                    setError(err.message);
                  } finally {
                    setPending("");
                  }
                }}
              >
                <Icon name="bag" size={16} /> Open offline checklist
              </button>
            )}
            {refreshFirst && refreshButton}
            <button
              className={refreshFirst ? "btn-soft" : "btn-primary"}
              disabled={busy}
              onClick={() =>
                open({ type: "custom", name: "", count: 1, unitPrice: "" })
              }
            >
              <Icon name="plus" size={17} />{" "}
              {past ? "Add to this week" : "Add item"}
            </button>
            {!refreshFirst && refreshButton}
            <button
              className="btn-soft"
              disabled={busy}
              onClick={() =>
                open({
                  type: "store",
                  stores:
                    (!past && list?.stores) || user.profile?.stores || stores,
                  policy:
                    (!past && list?.storePolicy) ||
                    user.profile?.storePolicy ||
                    "multiple",
                })
              }
            >
              Stores
            </button>
            {list && !past && !stale && (
              <button
                className="btn-soft"
                disabled={busy}
                // Open alternatives without applying a purchase.
                onClick={() => open({ type: "savings" })}
              >
                Try cheaper packages
              </button>
            )}
          </div>
          {/* Show page-level progress only when a dialog is not handling it. */}
          {busy && !dialog && <WorkingStatus>{pending}</WorkingStatus>}
          {!list ? (
            <Empty
              mascot="happy"
              title="Your list is empty"
              text="Add a shopping item or preview a plan to calculate a basket."
            />
          ) : (
            <>
              <section className="panel mb-3 shopping-budget-card">
                <h2>
                  {past ? "Past list · " : ""}Week of {niceDate(list.week)}
                </h2>
                <p className="muted">
                  {(!stale && list.chosenStore) || list.stores.join(" and ")} ·{" "}
                  {list.storePolicy === "single"
                    ? "One store"
                    : "Selected stores"}
                </p>
                <div className="shopping-summary">
                  <div>
                    <span>Weekly budget</span>
                    <strong>{money(list.budget)}</strong>
                  </div>
                  <div>
                    <span>
                      {past
                        ? "Saved remaining estimate"
                        : totals.total === null
                          ? "Known remaining estimate"
                          : "Remaining estimate"}
                    </span>
                    <strong>
                      {stale ? "Refresh needed" : money(totals.estimated)}
                    </strong>
                  </div>
                  <div>
                    <span>Actual spend</span>
                    <strong>{money(totals.actual)}</strong>
                  </div>
                  <div>
                    <span>{past ? "Saved checkout" : "Full checkout"}</span>
                    <strong>
                      {stale
                        ? "Refresh needed"
                        : totals.total === null
                          ? "Incomplete"
                          : money(totals.total)}
                    </strong>
                  </div>
                </div>
                {difference !== null && list.budget > 0 && (
                  <div
                    className="shopping-budget"
                    data-budget-status={budgetStatus}
                  >
                    <div className="shopping-budget-label">
                      <strong>{budgetStatus}</strong>
                      <span>
                        {difference < 0
                          ? `${money(-difference)} over budget`
                          : `${money(difference)} remaining`}
                      </span>
                    </div>
                    <progress
                      className="shopping-budget-progress"
                      aria-label="Estimated budget use"
                      aria-valuetext={`${money(estimate)} of ${money(list.budget)}`}
                      max={list.budget}
                      value={Math.min(estimate, list.budget)}
                    />
                  </div>
                )}
                {difference === null && !stale && (
                  <p className="shopping-budget-unavailable">
                    <Icon name="info" size={16} /> {budgetStatus}
                  </p>
                )}
                {!stale && totals.missing.length > 0 && (
                  <div className="note-box">
                    <PandaMessage expression="worried" size={32}>
                      {totals.missing.length}{" "}
                      {totals.missing.length === 1
                        ? "item still needs a price."
                        : "items still need prices."}{" "}
                      The known subtotal cannot verify your full budget.
                    </PandaMessage>
                  </div>
                )}
                {!past &&
                  !stale &&
                  totals.actual + totals.estimated > list.budget && (
                    <p className="alert-banner">
                      Known costs exceed the budget. Try cheaper packages or{" "}
                      {list.budgetSource === "weekly-plan" ? (
                        <Link to="/planner" state={{ date: list.week }}>
                          update the budget in Meal planner
                        </Link>
                      ) : (
                        <Link to="/profile">revise your budget</Link>
                      )}
                      .
                    </p>
                  )}
                <div className="action-row">
                  <button
                    className="btn-soft"
                    disabled={busy || stale}
                    onClick={() => exportList("pdf")}
                  >
                    Export PDF
                  </button>
                  <button
                    className="btn-soft"
                    disabled={busy || stale}
                    onClick={() => exportList("excel")}
                  >
                    Export XLSX
                  </button>
                </div>
              </section>
              <section className="panel shopping-table">
                <div className="basket-find">
                  <input
                    type="search"
                    aria-label="Search your shopping list"
                    placeholder="Find an item or store"
                    value={listQuery}
                    // Keep checklist filtering independent of catalogue search.
                    onChange={(event) => setListQuery(event.target.value)}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={remainingOnly}
                      onChange={(event) =>
                        // Hide bought rows without changing receipt data.
                        setRemainingOnly(event.target.checked)
                      }
                    />{" "}
                    Hide purchased
                  </label>
                  <small aria-live="polite">
                    {visibleItems.length} of {list.items.length} items
                  </small>
                </div>
                {!visibleItems.length && (
                  <p>
                    {list.items.length
                      ? "No items match these filters."
                      : "This list has no items."}{" "}
                    {(remainingOnly || query) && (
                      <button
                        className="text-button"
                        onClick={() => {
                          setListQuery("");
                          // Clear the purchase filter along with the search text.
                          setRemainingOnly(false);
                        }}
                      >
                        Clear filters
                      </button>
                    )}
                  </p>
                )}
                {visibleItems.map((item) => {
                  const byWeight = item.priceDetails?.sale === "by-weight";
                  const increment = item.priceDetails?.increment || 1;
                  const sourceLabel = priceSourceLabel(item.priceDetails);
                  return (
                    <article key={item.id} className="shopping-record">
                      <div>
                        <h3>
                          <IngredientEmoji item={item} />
                          {item.ingredientName || item.name}
                        </h3>
                        {item.required != null && (
                          <p>
                            {item.required} {item.unit} needed ·{" "}
                            {item.pantryUsed} {item.unit} already covered ·{" "}
                            {item.needed} {item.unit} remaining
                          </p>
                        )}
                        {!item.missing && item.count > 0 && (
                          <p>
                            {byWeight
                              ? `${item.purchased ? (item.actualCount ?? item.count) : (item.purchaseQuantity ?? item.count)} g by weight`
                              : `${item.purchased ? (item.actualCount ?? item.count) : item.count} × ${priceBasis(item.packageSize, item.unit)}`}{" "}
                            · {item.name}
                            {item.store ? ` · ${item.store}` : ""}
                          </p>
                        )}
                        {sourceLabel && (
                          <small className="muted">{sourceLabel}</small>
                        )}
                        {byWeight &&
                          item.unitPrice != null &&
                          !item.missing && (
                            <p className="muted">
                              {money(item.unitPrice)} per{" "}
                              {priceBasis(
                                item.priceDetails.quantity,
                                item.unit,
                              )}
                            </p>
                          )}
                        {item.missing && !item.purchased && (
                          <p className="field-error">{item.reason}</p>
                        )}
                        <PurchaseExplanation
                          item={item}
                          stale={stale}
                          past={past}
                        />
                      </div>
                      <div className="shopping-record-actions">
                        {/* Purchased rows use receipt values instead of package estimates. */}
                        {item.purchased ? (
                          <>
                            <Pill>Paid {money(item.actualCost)}</Pill>
                            {!past && (
                              <button
                                className="btn-soft"
                                onClick={() =>
                                  open({ type: "remove", id: item.id })
                                }
                              >
                                Uncheck purchase
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            {!stale && !item.missing && item.count > 0 && (
                              <strong>{money(item.subtotal)}</strong>
                            )}
                            {!past && item.count > 0 && (
                              <button
                                className="btn-soft"
                                aria-label={`Mark ${item.ingredientName || item.name} purchased`}
                                onClick={() =>
                                  open({
                                    type: "purchase",
                                    id: item.id,
                                    requestId: uid(),
                                    count: byWeight
                                      ? (item.purchaseQuantity ?? item.count)
                                      : item.count,
                                    byWeight,
                                    actualCost:
                                      stale || item.subtotal == null
                                        ? ""
                                        : item.subtotal / 1000,
                                    // Only a product linked to an ingredient can be added to pantry stock automatically.
                                    addPantry: Boolean(item.key),
                                    // Only linked items can create a pantry batch.
                                    canAdd: Boolean(item.key),
                                  })
                                }
                              >
                                Mark purchased
                              </button>
                            )}
                            {!past &&
                              !stale &&
                              !item.missing &&
                              item.count > 0 && (
                                <button
                                  className="text-button"
                                  onClick={() =>
                                    open({
                                      type: "edit",
                                      id: item.id,
                                      count: item.count,
                                      productId: item.productId,
                                      options: item.options || [],
                                      byWeight,
                                      increment,
                                      // Use the minimum for the selected product rather than another offer.
                                      minimum: item.options?.find(
                                        (option) =>
                                          option.productId === item.productId,
                                      )?.count,
                                    })
                                  }
                                >
                                  Edit quantity
                                </button>
                              )}
                            {!past && item.custom && (
                              <button
                                className="text-button"
                                onClick={() =>
                                  open({ type: "remove", id: item.id })
                                }
                              >
                                Remove
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </article>
                  );
                })}
                {!list.items.length && (
                  <p className="muted">
                    No items yet. Add an item or generate a meal plan.
                  </p>
                )}
              </section>
            </>
          )}
          {/* Expose prior baskets only after a shopping week has been archived. */}
          {user.shoppingHistory.length > 0 && (
            <section className="panel mt-3">
              <h2>Shopping history</h2>
              {user.shoppingHistory.map((old, index) => (
                <details key={`${old.week}-${index}`} className="history-entry">
                  <summary>
                    Week of {niceDate(old.week)} · {old.items.length} items
                  </summary>
                  <p>
                    Actual spend {money(old.totals?.actual || 0)} ·{" "}
                    {old.totals?.total == null
                      ? "Incomplete basket"
                      : `${money(old.totals.total)} saved checkout`}
                  </p>
                  <button
                    className="btn-soft"
                    onClick={() =>
                      exportShopping(old, "pdf", true).catch(() =>
                        notify("Export failed."),
                      )
                    }
                  >
                    Export this list
                  </button>
                </details>
              ))}
            </section>
          )}
        </>
      )}
      {initialTab === "pantry" && (
        <>
          <button
            className="btn-primary mb-3"
            disabled={!parts.length}
            onClick={() =>
              open({
                type: "pantry",
                // Seed the ingredient picker with an existing catalogue key.
                key: parts[0].key,
                unit: parts[0].unit,
                quantity: 1,
                expiry: "",
              })
            }
          >
            <Icon name="plus" size={17} /> Add pantry stock
          </button>
          {user.pantry.length === 0 && (
            <Empty
              title="No pantry stock yet"
              text="Add an ingredient, or choose to add a purchased package to My kitchen."
            />
          )}
          {user.pantry.length > 0 && (
            <section className="panel shopping-table">
              {/* Render separate batches so identical foods can expire independently. */}
              {user.pantry.map((batch) => {
                const ingredient = parts.find((part) => part.key === batch.key);
                return (
                  <article className="shopping-record" key={batch.id}>
                    <div>
                      <h3>
                        <IngredientEmoji item={ingredient || batch} />
                        {ingredient?.name || batch.foodId}
                      </h3>
                      <p>
                        {round(batch.quantity, 4)} {batch.unit} ·{" "}
                        {ingredient?.weight_basis}
                      </p>
                      <small>
                        {batch.expiry
                          ? `Expires ${niceDate(batch.expiry)}`
                          : "No expiry recorded"}
                      </small>
                      {batch.expiry && batch.expiry < today() && (
                        <Pill tone="amber">Expired</Pill>
                      )}
                    </div>
                    <div className="action-row">
                      <button
                        className="btn-soft"
                        onClick={() => open({ type: "pantry", ...batch })}
                      >
                        Edit stock
                      </button>
                      <button
                        className="text-button"
                        onClick={() =>
                          open({ type: "remove-pantry", id: batch.id })
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>
          )}
        </>
      )}
      {initialTab === "catalogue" && (
        <>
          {productId ? (
            <div className="action-row mb-3">
              <Link
                className="btn-soft"
                to="/groceries"
                onClick={() => {
                  // Reset both filters and pagination when leaving a product link.
                  setSearch("");
                  setStore("");
                  setPage(1);
                }}
              >
                Browse all groceries
              </Link>
            </div>
          ) : (
            <div className="form-grid grocery-notice">
              <Field
                label="Search product names"
                name="grocery-search"
                value={search}
                onChange={(event) => {
                  // Keep the typed search independent of the basket filter.
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
              <Field label="Store" id="grocery-store">
                <select
                  id="grocery-store"
                  // Keep store scope separate from free-text search.
                  value={store}
                  onChange={(event) => {
                    setStore(event.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">Both stores</option>
                  {stores.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </Field>
            </div>
          )}
          {catalogueError && (
            <div className="note-box">
              <p role="alert">{catalogueError}</p>
              <button
                className="btn-soft"
                onClick={() => setCatalogueAttempt((attempt) => attempt + 1)}
              >
                Retry search
              </button>
            </div>
          )}
          {catalogueLoading && <WorkingStatus>Loading products…</WorkingStatus>}
          {catalogue && !catalogueError && !catalogueLoading && (
            <>
              <p>
                {catalogue.total.toLocaleString("en-GB")} products. Price
                snapshots do not confirm store availability.
              </p>
              <section className="panel shopping-table">
                {catalogue.products.map((product) => {
                  const byWeight = product.priceDetails?.sale === "by-weight";
                  const increment = product.priceDetails?.increment || 1;
                  // Derive the starting amount from the product's selling basis.
                  const initialWeight =
                    product.priceDetails?.minQuantity || increment;
                  const rateOnly = product.priceDetails?.sale === "rate-only";
                  const sourceLabel = priceSourceLabel(product.priceDetails);
                  return (
                    <article className="shopping-record" key={product.id}>
                      <div>
                        <h3>{product.name}</h3>
                        <p>
                          {product.store} ·{" "}
                          {product.brand || "Brand not listed"}
                        </p>
                        {(sourceLabel || product.confidence === "low") && (
                          <small>
                            {[
                              sourceLabel,
                              product.confidence === "low" && "Low confidence",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        )}
                        {/* Only offer a source link when the product includes one. */}
                        {product.priceDetails?.url && (
                          <p>
                            <a
                              href={product.priceDetails.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              View price source
                            </a>
                          </p>
                        )}
                        {product.raw?.loyalty_credit_tnd != null && (
                          <p>
                            Loyalty credit{" "}
                            {money(toMillimes(product.raw.loyalty_credit_tnd))}
                          </p>
                        )}
                        {product.raw?.card_price_tnd != null && (
                          <p>
                            Card price{" "}
                            {money(toMillimes(product.raw.card_price_tnd))}
                          </p>
                        )}
                      </div>
                      <div className="shopping-record-actions">
                        <span>
                          {product.price == null
                            ? "Price unavailable"
                            : money(product.price)}
                          {product.price != null &&
                            ((byWeight || rateOnly) &&
                            product.priceDetails.quantity
                              ? ` / ${priceBasis(product.priceDetails.quantity, product.unit)}${byWeight ? " · Loose weight" : " · Reference rate"}`
                              : product.packageSize
                                ? ` / ${priceBasis(product.packageSize, product.unit)}`
                                : " · Package basis unknown")}
                        </span>
                        {byWeight && product.priceDetails?.increment > 1 && (
                          <small className="muted">
                            Sold in {increment} g increments
                          </small>
                        )}
                        {!product.currentEstimate && product.price != null && (
                          <small className="muted">
                            Unavailable for current checkout
                          </small>
                        )}
                        {product.currentEstimate &&
                          !user.profile?.allergies?.length && (
                            <button
                              className="btn-soft"
                              onClick={() =>
                                open({
                                  type: "custom",
                                  name: product.name,
                                  productId: product.id,
                                  // Use weight for loose goods and pack count otherwise.
                                  count: byWeight ? initialWeight : 1,
                                  byWeight,
                                  increment,
                                  minimum: byWeight ? initialWeight : 1,
                                  unitPrice: "",
                                })
                              }
                            >
                              Add to list
                            </button>
                          )}
                      </div>
                    </article>
                  );
                })}
                {!catalogue.products.length && (
                  <p>
                    {productId
                      ? "This grocery product is no longer listed."
                      : "No product names match your search."}
                  </p>
                )}
              </section>
              {!productId && (
                <div className="action-row mt-3">
                  <button
                    className="btn-soft"
                    disabled={page <= 1}
                    onClick={() => setPage(page - 1)}
                  >
                    Previous page
                  </button>
                  <span>Page {page}</span>
                  <button
                    className="btn-soft"
                    // Stop paging once the visible range covers the server total.
                    disabled={page * 50 >= catalogue.total}
                    onClick={() => setPage(page + 1)}
                  >
                    Next page
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
      {dialog?.type === "savings" && list && (
        <BasketSavings
          list={list}
          error={error}
          busy={busy}
          onClose={() => setDialog(null)}
          onSelect={(item) => save("/item", item, "Package updated.", false)}
        />
      )}
      <Dialog
        show={Boolean(dialog && dialog.type !== "savings")}
        onHide={() => setDialog(null)}
        title={
          {
            pantry: "Pantry stock",
            purchase: "Record the purchase",
            "purchase-all": "Record all remaining purchases?",
            custom: "Add shopping item",
            edit: "Edit quantity",
            store: "Choose where to shop",
            remove: "Change shopping list",
            "remove-pantry": "Remove pantry stock",
          }[dialog?.type]
        }
      >
        {/* The dialog type determines which payload the shared form submits. */}
        {dialog && (
          <form onSubmit={submit}>
            {dialog.type === "purchase-all" && (
              <>
                <p>
                  This records every remaining item on the full list at its
                  listed price, including items hidden by filters.
                </p>
                {totals?.missing.length ? (
                  <p className="form-error">
                    Record missing prices individually first.
                  </p>
                ) : (
                  <p>
                    Additional spend{" "}
                    <strong>{money(totals?.estimated ?? 0)}</strong>
                  </p>
                )}
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={dialog.addPantry}
                    onChange={(event) =>
                      update("addPantry", event.target.checked)
                    }
                  />{" "}
                  Add ingredients to my pantry
                </label>
              </>
            )}
            {dialog.type === "pantry" && (
              <>
                <Field
                  label="Ingredient and preparation"
                  id="pantry-ingredient"
                >
                  <select
                    id="pantry-ingredient"
                    value={dialog.key}
                    onChange={(event) => {
                      const item = parts.find(
                        (part) => part.key === event.target.value,
                      );
                      setDialog({ ...dialog, key: item.key, unit: item.unit });
                    }}
                  >
                    {parts.map((part) => (
                      <option key={part.key} value={part.key}>
                        {ingredientIcon(part)} {part.name} · {part.unit} ·{" "}
                        {part.weight_basis}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="form-grid">
                  <Field
                    label="Quantity"
                    name="pantry-quantity"
                    type="number"
                    min=".001"
                    step="any"
                    value={dialog.quantity}
                    // Convert the quantity before calculating unit changes.
                    onChange={(event) =>
                      update("quantity", Number(event.target.value))
                    }
                    required
                  />
                  <Field label="Unit" id="pantry-unit">
                    <select
                      id="pantry-unit"
                      value={dialog.unit}
                      onChange={(event) => update("unit", event.target.value)}
                    >
                      {(unitChoices[part?.unit] || [dialog.unit]).map(
                        (unit) => (
                          <option key={unit}>{unit}</option>
                        ),
                      )}
                    </select>
                  </Field>
                </div>
                <Field
                  label="Expiry date (optional)"
                  name="pantry-expiry"
                  type="date"
                  value={dialog.expiry}
                  onChange={(event) => update("expiry", event.target.value)}
                />
              </>
            )}
            {dialog.type === "custom" && (
              <>
                <Field
                  label="Item name"
                  name="custom-name"
                  // Edit a local item draft before committing changes.
                  value={dialog.name}
                  readOnly={Boolean(dialog.productId)}
                  maxLength={180}
                  onChange={(event) => update("name", event.target.value)}
                  required
                />
                {!dialog.productId && (
                  <Field
                    label="Price per item in TND"
                    name="manual-price"
                    type="number"
                    min="0"
                    step=".001"
                    value={dialog.unitPrice}
                    onChange={(event) =>
                      update("unitPrice", event.target.value)
                    }
                    required
                  />
                )}
              </>
            )}
            {["custom", "edit", "purchase"].includes(dialog.type) && (
              <Field
                label={
                  dialog.byWeight
                    ? dialog.type === "purchase"
                      ? "Weight purchased (g)"
                      : "Weight to buy (g)"
                    : dialog.type === "purchase"
                      ? "Packages purchased"
                      : "Packages or items"
                }
                name="package-count"
                type="number"
                min={
                  dialog.type === "purchase"
                    ? 1
                    : dialog.minimum ||
                      (dialog.byWeight ? dialog.increment || 1 : 1)
                }
                max={dialog.byWeight ? 100000 : 999}
                step={
                  dialog.byWeight && dialog.type !== "purchase"
                    ? dialog.increment || 1
                    : 1
                }
                value={dialog.count}
                onChange={(event) =>
                  update("count", Number(event.target.value))
                }
                required
              />
            )}
            {dialog.type === "edit" && dialog.options.length > 1 && (
              <Field label="Product and store" id="package-option">
                <select
                  id="package-option"
                  value={dialog.productId}
                  onChange={(event) => {
                    const option = dialog.options.find(
                      (item) => item.productId === event.target.value,
                    );
                    setDialog({
                      ...dialog,
                      productId: option.productId,
                      // Use the quantity quoted for the selected replacement.
                      count: option.count,
                      byWeight: option.priceDetails?.sale === "by-weight",
                      increment: option.priceDetails?.increment || 1,
                      minimum: option.count,
                    });
                  }}
                >
                  {/* Compare the package choices for this row only. */}
                  {dialog.options.map((option) => (
                    <option key={option.productId} value={option.productId}>
                      {option.name} · {option.store} · {money(option.unitPrice)}{" "}
                      /{" "}
                      {priceBasis(
                        option.priceDetails?.sale === "by-weight"
                          ? option.priceDetails.quantity
                          : option.packageSize,
                        option.unit,
                      )}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {dialog.type === "purchase" && (
              <>
                <Field
                  label="Actual checkout cost in TND"
                  name="actual-cost"
                  type="number"
                  min="0"
                  step=".001"
                  value={dialog.actualCost}
                  onChange={(event) => update("actualCost", event.target.value)}
                  required
                />
                {dialog.canAdd && (
                  <label className="check-label">
                    <input
                      type="checkbox"
                      // Let purchases count toward spending independently of pantry stock.
                      checked={dialog.addPantry}
                      onChange={(event) =>
                        update("addPantry", event.target.checked)
                      }
                    />{" "}
                    Add this purchase to My kitchen
                  </label>
                )}
              </>
            )}
            {dialog.type === "store" && (
              <>
                {stores.map((store) => (
                  <label className="check-label" key={store}>
                    <input
                      type="checkbox"
                      checked={dialog.stores.includes(store)}
                      onChange={(event) =>
                        update(
                          "stores",
                          event.target.checked
                            ? [...dialog.stores, store]
                            : dialog.stores.filter((name) => name !== store),
                        )
                      }
                    />{" "}
                    {store}
                  </label>
                ))}
                <label className="check-label">
                  <input
                    type="checkbox"
                    checked={dialog.policy === "single"}
                    onChange={(event) =>
                      update(
                        "policy",
                        event.target.checked ? "single" : "multiple",
                      )
                    }
                  />{" "}
                  Keep the estimate to one store
                </label>
              </>
            )}
            {/* Share the confirmation layout across removal actions. */}
            {dialog.type.startsWith("remove") && (
              <p>Confirm this change to update your saved records.</p>
            )}
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            {approval && (
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={Boolean(dialog.approveOverBudget)}
                  onChange={(event) =>
                    update("approveOverBudget", event.target.checked)
                  }
                />{" "}
                Approve this shopping change above my budget
              </label>
            )}
            <button
              className="btn-primary"
              disabled={
                busy ||
                (dialog.type === "purchase-all" &&
                  Boolean(totals?.missing.length)) ||
                (dialog.type === "store" && !dialog.stores.length)
              }
            >
              {busy ? "Saving…" : "Confirm"}
            </button>
          </form>
        )}
      </Dialog>
    </>
  );
}
