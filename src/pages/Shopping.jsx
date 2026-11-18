import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Empty,
  Field,
  Dialog,
  Pill,
} from "../components/UI";
import { api } from "../lib/api";
import { money, niceDate, round, toMillimes, today, uid } from "../lib/core";
import { exportShopping } from "../lib/exports";

const stores = ["Carrefour", "Monoprix"];
const unitChoices = { g: ["g", "kg"], ml: ["ml", "l"], piece: ["piece"] };

function priceLabel(price) {
  if (price?.kind === "dated-promotion")
    return `Dated Monoprix promotion · ${price.flyer || "Flyer date unavailable"}`;
  if (price?.kind === "dated-manual")
    return `Verified price · ${price.validFrom} to ${price.validUntil}`;
  return price?.kind === "site" ? "Site price snapshot" : "";
}

export default function Shopping({ initialTab = "list" }) {
  const { user, db, mutate, notify } = useApp();
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [approval, setApproval] = useState(false);
  const [search, setSearch] = useState("");
  const [store, setStore] = useState("");
  const [page, setPage] = useState(1);
  const [catalogue, setCatalogue] = useState(null);
  const [catalogueError, setCatalogueError] = useState("");
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const list = user.shopping;
  const totals = list?.totals;
  const parts = useMemo(
    () =>
      [
        ...new Map(
          db.recipes
            .flatMap((row) => row.ingredients)
            .map((part) => [part.key, part]),
        ).values(),
      ].sort((a, b) => a.name.localeCompare(b.name)),
    [db.recipes],
  );
  const part = parts.find((part) => part.key === dialog?.key);

  useEffect(() => {
    if (initialTab !== "catalogue") return;
    const controller = new AbortController();
    setCatalogueLoading(true);
    setCatalogueError("");
    const timer = setTimeout(() => {
      const params = new URLSearchParams({
        q: search,
        store,
        page: String(page),
      });
      api(`/catalogue/products?${params}`, { signal: controller.signal })
        .then(setCatalogue)
        .catch((error) => {
          if (error.name !== "AbortError") setCatalogueError(error.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setCatalogueLoading(false);
        });
    }, 170);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [initialTab, search, store, page]);

  function open(fields) {
    setError("");
    setApproval(false);
    setDialog(fields);
  }
  async function save(path, body, message, close = true) {
    setError("");
    setBusy(true);
    try {
      await mutate(`/shopping${path}`, body);
      if (close) setDialog(null);
      if (message) notify(message);
      return true;
    } catch (error) {
      setError(error.message);
      if (error.details?.shortfall) setApproval(true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function submit(event) {
    event.preventDefault();
    const { type, ...body } = dialog;
    if (type === "pantry") return save("/pantry", body, "Pantry stock saved.");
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
          unitPrice: body.unitPrice === "" ? null : toMillimes(body.unitPrice),
        },
        "Shopping item added.",
      );
    if (type === "edit") return save("/item", body, "Shopping item updated.");
    if (type === "store")
      return save("/refresh", body, "Store selection updated.");
    if (type === "remove")
      return save("/remove", body, "Shopping list updated.");
    return save("/pantry/remove", body, "Pantry batch removed.");
  }
  function update(key, value) {
    setDialog({ ...dialog, [key]: value });
  }
  async function exportList(type) {
    setBusy(true);
    try {
      await exportShopping(list, type);
    } catch {
      notify("The shopping export could not be created.");
    } finally {
      setBusy(false);
    }
  }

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
              : "See which whole packages you need, what is already in your kitchen, and what you spent."
        }
      />
      <div className="action-row tab-row">
        <Link
          className={initialTab === "list" ? "btn-primary" : "btn-soft"}
          to="/shopping"
        >
          Shopping list
        </Link>
        <Link
          className={initialTab === "pantry" ? "btn-primary" : "btn-soft"}
          to="/pantry"
        >
          My kitchen
        </Link>
        <Link
          className={initialTab === "catalogue" ? "btn-primary" : "btn-soft"}
          to="/groceries"
        >
          Grocery catalogue
        </Link>
      </div>
      {!dialog && error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {initialTab === "list" && (
        <>
          <div className="action-row mb-3">
            <button
              className="btn-primary"
              onClick={() =>
                open({ type: "custom", name: "", count: 1, unitPrice: "" })
              }
            >
              <Icon name="plus" size={17} /> Add item
            </button>
            <button
              className="btn-soft"
              disabled={busy}
              onClick={() =>
                save("/refresh", {}, "Shopping estimate refreshed.", false)
              }
            >
              Refresh from plan
            </button>
            <button
              className="btn-soft"
              onClick={() =>
                open({
                  type: "store",
                  stores: list?.stores || user.profile?.stores || stores,
                  policy:
                    list?.storePolicy ||
                    user.profile?.storePolicy ||
                    "multiple",
                })
              }
            >
              Stores
            </button>
            {list && (
              <button
                className="btn-soft"
                disabled={busy}
                onClick={() =>
                  save(
                    "/refresh",
                    { cheapest: true },
                    "Cheapest reviewed packages selected.",
                    false,
                  )
                }
              >
                Try cheaper packages
              </button>
            )}
          </div>
          {!list ? (
            <Empty
              title="Your list is empty"
              text="Add a shopping item or preview a plan to calculate a basket."
            />
          ) : (
            <>
              <section className="panel mb-3">
                <h2>Week of {niceDate(list.week)}</h2>
                <p className="muted">
                  {list.chosenStore || list.stores.join(" and ")} ·{" "}
                  {list.storePolicy === "single"
                    ? "One store"
                    : "Selected stores"}
                </p>
                <div className="shopping-summary">
                  <div>
                    <span>Budget</span>
                    <strong>{money(list.budget)}</strong>
                  </div>
                  <div>
                    <span>Known remaining estimate</span>
                    <strong>{money(totals.estimated)}</strong>
                  </div>
                  <div>
                    <span>Actual spend</span>
                    <strong>{money(totals.actual)}</strong>
                  </div>
                  <div>
                    <span>Full checkout</span>
                    <strong>
                      {totals.total === null
                        ? "Incomplete"
                        : money(totals.total)}
                    </strong>
                  </div>
                </div>
                {list.needsRefresh && (
                  <p className="note-box">
                    Your plan or pantry changed. Refresh this list to update the
                    estimate.
                  </p>
                )}
                {totals.missing.length > 0 && (
                  <p className="note-box">
                    {totals.missing.length} item(s) lack a usable price. The
                    known subtotal cannot verify your full budget.
                  </p>
                )}
                {totals.actual + totals.estimated > list.budget && (
                  <p className="alert-banner">
                    Known costs exceed the budget. Try cheaper packages or{" "}
                    <Link to="/profile">revise your budget</Link>.
                  </p>
                )}
                <div className="action-row">
                  <button
                    className="btn-soft"
                    disabled={busy}
                    onClick={() => exportList("pdf")}
                  >
                    Export PDF
                  </button>
                  <button
                    className="btn-soft"
                    disabled={busy}
                    onClick={() => exportList("excel")}
                  >
                    Export XLSX
                  </button>
                </div>
              </section>
              <section className="panel shopping-table">
                {list.items.map((item) => (
                  <article key={item.id} className="shopping-record">
                    <div>
                      <h3>{item.ingredientName || item.name}</h3>
                      {item.required != null && (
                        <p>
                          {item.required} {item.unit} needed · {item.pantryUsed}{" "}
                          {item.unit} from pantry · {item.needed} {item.unit}{" "}
                          remaining
                        </p>
                      )}
                      {!item.missing && item.count > 0 && (
                        <p>
                          {item.purchased ? item.actualCount : item.count} ×{" "}
                          {item.packageSize} {item.unit} · {item.name}
                          {item.store ? ` · ${item.store}` : ""}
                        </p>
                      )}
                      {item.priceDetails && (
                        <small className="muted">
                          {priceLabel(item.priceDetails)}
                        </small>
                      )}
                      {item.missing && !item.purchased && (
                        <p className="field-error">{item.reason}</p>
                      )}
                    </div>
                    <div className="shopping-record-actions">
                      {item.purchased ? (
                        <>
                          <Pill>Paid {money(item.actualCost)}</Pill>
                          <button
                            className="btn-soft"
                            onClick={() =>
                              open({ type: "remove", id: item.id })
                            }
                          >
                            Uncheck purchase
                          </button>
                        </>
                      ) : (
                        <>
                          {!item.missing && item.count > 0 && (
                            <strong>{money(item.subtotal)}</strong>
                          )}
                          {item.count > 0 && (
                            <button
                              className="btn-soft"
                              aria-label={`Mark ${item.ingredientName || item.name} purchased`}
                              onClick={() =>
                                open({
                                  type: "purchase",
                                  id: item.id,
                                  requestId: uid(),
                                  count: item.count,
                                  actualCost:
                                    item.subtotal == null
                                      ? ""
                                      : item.subtotal / 1000,
                                  addPantry: Boolean(item.key),
                                  canAdd: Boolean(item.key),
                                })
                              }
                            >
                              Mark purchased
                            </button>
                          )}
                          {!item.missing && item.count > 0 && (
                            <button
                              className="text-button"
                              onClick={() =>
                                open({
                                  type: "edit",
                                  id: item.id,
                                  count: item.count,
                                  productId: item.productId,
                                  options: item.options || [],
                                })
                              }
                            >
                              Edit packages
                            </button>
                          )}
                          {item.custom && (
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
                ))}
                {!list.items.length && (
                  <p className="muted">
                    No items yet. Add an item or generate a meal plan.
                  </p>
                )}
              </section>
            </>
          )}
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
                      : money(old.totals.total)}
                  </p>
                  <button
                    className="btn-soft"
                    onClick={() =>
                      exportShopping(old, "pdf").catch(() =>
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
              {user.pantry.map((batch) => {
                const ingredient = parts.find((part) => part.key === batch.key);
                return (
                  <article className="shopping-record" key={batch.id}>
                    <div>
                      <h3>{ingredient?.name || batch.foodId}</h3>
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
          <div className="form-grid grocery-notice">
            <Field
              label="Search product names"
              name="grocery-search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
            <Field label="Store" id="grocery-store">
              <select
                id="grocery-store"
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
          {catalogueError && (
            <p role="alert" className="form-error">
              {catalogueError}
            </p>
          )}
          {catalogueLoading && <p role="status">Loading products…</p>}
          {catalogue && !catalogueLoading && (
            <>
              <p>
                {catalogue.total.toLocaleString("en-GB")} products. Price
                snapshots do not confirm store availability.
              </p>
              <section className="panel shopping-table">
                {catalogue.products.map((product) => (
                  <article className="shopping-record" key={product.id}>
                    <div>
                      <h3>{product.name}</h3>
                      <p>
                        {product.store} · {product.brand || "Brand not listed"}
                      </p>
                      <small>
                        {priceLabel(product.priceDetails)}
                        {product.confidence === "low"
                          ? " · Low confidence"
                          : ""}
                      </small>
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
                        {product.price === null
                          ? "Price unavailable"
                          : money(product.price)}
                        {product.packageSize
                          ? ` / ${product.packageSize} ${product.unit}`
                          : " · Package basis unknown"}
                      </span>
                      {!user.profile?.allergies?.length && (
                        <button
                          className="btn-soft"
                          onClick={() =>
                            open({
                              type: "custom",
                              name: product.name,
                              productId: product.id,
                              count: 1,
                              unitPrice: "",
                            })
                          }
                        >
                          Add to list
                        </button>
                      )}
                    </div>
                  </article>
                ))}
                {!catalogue.products.length && (
                  <p>No product names match your search.</p>
                )}
              </section>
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
                  disabled={page * 50 >= catalogue.total}
                  onClick={() => setPage(page + 1)}
                >
                  Next page
                </button>
              </div>
            </>
          )}
        </>
      )}
      <Dialog
        show={Boolean(dialog)}
        onHide={() => setDialog(null)}
        title={
          {
            pantry: "Pantry stock",
            purchase: "Record the purchase",
            custom: "Add shopping item",
            edit: "Edit packages",
            store: "Choose where to shop",
            remove: "Change shopping list",
            "remove-pantry": "Remove pantry stock",
          }[dialog?.type]
        }
      >
        {dialog && (
          <form onSubmit={submit}>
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
                        {part.name} · {part.unit} · {part.weight_basis}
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
                  value={dialog.name}
                  readOnly={Boolean(dialog.productId)}
                  maxLength={180}
                  onChange={(event) => update("name", event.target.value)}
                  required
                />
                {!dialog.productId && (
                  <Field
                    label="Price per item in TND (optional)"
                    name="manual-price"
                    type="number"
                    min="0"
                    step=".001"
                    value={dialog.unitPrice}
                    onChange={(event) =>
                      update("unitPrice", event.target.value)
                    }
                  />
                )}
              </>
            )}
            {["custom", "edit", "purchase"].includes(dialog.type) && (
              <Field
                label={
                  dialog.type === "purchase"
                    ? "Packages purchased"
                    : "Packages or items"
                }
                name="package-count"
                type="number"
                min="1"
                max="999"
                step="1"
                value={dialog.count}
                onChange={(event) =>
                  update("count", Number(event.target.value))
                }
                required
              />
            )}
            {dialog.type === "edit" && dialog.options.length > 1 && (
              <Field label="Package and store" id="package-option">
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
                      count: option.count,
                    });
                  }}
                >
                  {dialog.options.map((option) => (
                    <option key={option.productId} value={option.productId}>
                      {option.name} · {option.store} · {option.packageSize}{" "}
                      {option.unit} · {money(option.unitPrice)}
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
                      checked={dialog.addPantry}
                      onChange={(event) =>
                        update("addPantry", event.target.checked)
                      }
                    />{" "}
                    Add these packages to My kitchen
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
                busy || (dialog.type === "store" && !dialog.stores.length)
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
