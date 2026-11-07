import { useState } from "react";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Pill,
  Empty,
  Field,
  Dialog,
  ProgressLine,
} from "../components/UI";
import { foods, stores as storeNames } from "../data/catalog";
import {
  shoppingTotals,
  money,
  toMillimes,
  uid,
  today,
  weekStart,
  round,
} from "../lib/core";
import { exportShopping } from "../lib/exports";
import { listFromPlan } from "../lib/plans";
export default function Shopping() {
  const { user, db, updateUser, notify } = useApp();
  const [tab, setTab] = useState("list"),
    [purchase, setPurchase] = useState(null),
    [actual, setActual] = useState(""),
    [actualCount, setActualCount] = useState(1),
    [addPantry, setAddPantry] = useState(true),
    [pantryForm, setPantryForm] = useState(null),
    [custom, setCustom] = useState(false),
    [budgetOpen, setBudgetOpen] = useState(false),
    [newBudget, setNewBudget] = useState(
      user.shopping?.budget / 1000 || user.profile?.budget || 120,
    ),
    [decision, setDecision] = useState(false),
    [noCheaper, setNoCheaper] = useState(false),
    [history, setHistory] = useState(false),
    [exporting, setExporting] = useState("");
  const list = user.shopping,
    totals = list ? shoppingTotals(list.items) : null;
  function setList(fn) {
    updateUser((u) => ({ ...u, shopping: fn(u.shopping) }));
  }
  function refresh(
    policy = list?.storePolicy || user.profile?.storePolicy || "multiple",
    stores = list?.stores || user.profile?.stores || storeNames,
  ) {
    if (!stores.length) return;
    const week = weekStart(),
      plan = user.plan.filter((p) => weekStart(p.date) === week);
    if (!plan.length && (!list || list.week !== week)) {
      notify(
        "There is no meal plan for this week. You can add shopping items manually.",
      );
      return;
    }
    updateUser((u) => ({
      ...u,
      shoppingHistory: u.shopping
        ? [u.shopping, ...(u.shoppingHistory || [])].slice(0, 15)
        : u.shoppingHistory,
      shopping: listFromPlan(u, db, week, stores, policy),
    }));
    notify("Shopping list refreshed. The previous version is kept in history.");
  }
  function undoPurchase(id) {
    updateUser((u) => {
      const item = u.shopping?.items.find((row) => row.id === id);
      if (!item?.purchased) return u;
      return {
        ...u,
        pantry: item.pantryBatchId
          ? u.pantry.filter((batch) => batch.id !== item.pantryBatchId)
          : u.pantry,
        shopping: {
          ...u.shopping,
          needsRefresh: true,
          items: u.shopping.items.map((row) =>
            row.id === id
              ? {
                  ...row,
                  purchased: false,
                  actualCost: null,
                  actualCount: null,
                  addedToPantry: false,
                  pantryBatchId: null,
                }
              : row,
          ),
        },
      };
    });
  }
  function togglePurchase(item) {
    if (item.purchased) {
      undoPurchase(item.id);
      notify(
        item.pantryBatchId
          ? "Purchase unchecked and its pantry batch removed."
          : "Purchase unchecked.",
      );
      return;
    }
    setPurchase(item);
    setActual((((item.count || 0) * item.unitPrice) / 1000).toFixed(3));
    setActualCount(item.count);
    setAddPantry(true);
  }
  function buy(e) {
    e.preventDefault();
    const id = purchase.id,
      count = Number(actualCount);
    if (!Number.isInteger(count) || count <= 0 || count > 999) return;
    const batch =
      addPantry && purchase.foodId
        ? {
            id: uid(),
            foodId: purchase.foodId,
            quantity: count * purchase.packageSize,
            unit: purchase.unit,
            expiry: "",
          }
        : null;
    updateUser((u) => {
      const item = u.shopping?.items.find((row) => row.id === id);
      if (!item || item.purchased) return u;
      return {
        ...u,
        pantry: batch ? [...u.pantry, batch] : u.pantry,
        shopping: {
          ...u.shopping,
          items: u.shopping.items.map((row) =>
            row.id === id
              ? {
                  ...row,
                  purchased: true,
                  actualCost: toMillimes(actual),
                  actualCount: count,
                  addedToPantry: !!batch,
                  pantryBatchId: batch?.id || null,
                }
              : row,
          ),
        },
      };
    });
    notify("Purchase recorded.", () => undoPurchase(id));
    setPurchase(null);
  }
  function cheaper() {
    // Respect manually edited quantities while comparing equivalent packages.
    const allowed =
      list.storePolicy === "single"
        ? [
            ...new Set(
              list.items
                .filter((i) => !i.custom && i.store)
                .map((i) => i.store),
            ),
          ].slice(0, 1)
        : list.stores;
    const items = list.items.map((item) => {
      if (item.purchased || item.custom || item.missing || !item.count)
        return item;
      const needed = item.count * item.packageSize;
      const options = db.products
        .filter(
          (p) =>
            p.foodId === item.foodId &&
            p.enabled !== false &&
            p.packageSize > 0,
        )
        .flatMap((p) =>
          Object.entries(p.prices)
            .filter(
              ([store, price]) =>
                allowed.includes(store) &&
                Number.isInteger(price) &&
                price >= 0,
            )
            .map(([store, unitPrice]) => ({
              ...item,
              productId: p.id,
              name: p.name,
              packageSize: p.packageSize,
              unit: p.unit,
              store,
              unitPrice,
              count: Math.ceil(needed / p.packageSize),
            })),
        );
      options.sort((a, b) => a.count * a.unitPrice - b.count * b.unitPrice);
      return options[0] &&
        options[0].count * options[0].unitPrice < item.count * item.unitPrice
        ? options[0]
        : item;
    });
    const after = shoppingTotals(items);
    setDecision(false);
    if (after.estimated >= totals.estimated) {
      setNoCheaper(true);
      return;
    }
    setList((l) => ({ ...l, items }));
    if (after.estimated > list.budget) setNoCheaper(true);
    else notify("Lower-priced options applied within your store preferences.");
  }
  async function doExport(type) {
    setExporting(type);
    try {
      await exportShopping(list, type);
      notify(`${type === "excel" ? "Excel" : "PDF"} shopping list downloaded.`);
    } catch {
      notify("The export could not be created. Please try again.");
    } finally {
      setExporting("");
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="Groceries"
        title="Shopping & pantry"
        description="Compare whole-package prices, use what you have and record what you paid."
        action={
          <div className="button-row">
            <button
              className="btn-soft"
              onClick={() => setTab(tab === "list" ? "pantry" : "list")}
            >
              <Icon name={tab === "list" ? "leaf" : "bag"} />
              {tab === "list" ? "Open pantry" : "Shopping list"}
            </button>
            <button
              className="btn-primary"
              onClick={() =>
                tab === "list"
                  ? setCustom(true)
                  : setPantryForm({ foodId: "oats", quantity: 100, expiry: "" })
              }
            >
              <Icon name="plus" size={17} />
              Add {tab === "list" ? "item" : "pantry food"}
            </button>
          </div>
        }
      />
      <div className="tab-row">
        <button
          className={tab === "list" ? "active" : ""}
          onClick={() => setTab("list")}
        >
          Shopping list
        </button>
        <button
          className={tab === "pantry" ? "active" : ""}
          onClick={() => setTab("pantry")}
        >
          My pantry <span className="count">{user.pantry.length}</span>
        </button>
        <button onClick={() => setHistory(true)}>List history</button>
      </div>
      {tab === "list" ? (
        <>
          {list ? (
            <>
              <section
                className={`budget-banner ${totals.estimated > list.budget ? "over-budget" : ""}`}
              >
                <div>
                  <span className="eyebrow">THIS WEEK’S BASKET</span>
                  <h2>
                    {money(totals.estimated)}{" "}
                    <small>of {money(list.budget)}</small>
                  </h2>
                  <ProgressLine value={totals.estimated} max={list.budget} />
                  <p>
                    {totals.estimated <= list.budget
                      ? `${money(list.budget - totals.estimated)} left in your budget`
                      : `${money(totals.estimated - list.budget)} above your budget`}
                    {totals.missing > 0 &&
                      ` · ${totals.missing} items need a price`}
                  </p>
                </div>
                <div className="budget-action">
                  <Pill
                    tone={totals.estimated > list.budget ? "amber" : "green"}
                  >
                    {totals.estimated > list.budget
                      ? "Let’s adjust your basket"
                      : "A little room to breathe"}
                  </Pill>
                  <button
                    className="btn-soft"
                    onClick={() =>
                      totals.estimated > list.budget
                        ? setDecision(true)
                        : setBudgetOpen(true)
                    }
                  >
                    {totals.estimated > list.budget
                      ? "Review budget options"
                      : "Edit budget"}
                    <Icon name="arrow" size={16} />
                  </button>
                </div>
                <span className="budget-art" aria-hidden="true">
                  🛍️
                </span>
              </section>
              <div className="shopping-toolbar">
                <div className="button-row">
                  <select
                    aria-label="Store policy"
                    value={list.storePolicy}
                    onChange={(e) => refresh(e.target.value)}
                  >
                    <option value="multiple">Compare stores</option>
                    <option value="single">Single-store trip</option>
                  </select>
                  {storeNames.map((s) => (
                    <label className="check-label" key={s}>
                      <input
                        type="checkbox"
                        checked={list.stores.includes(s)}
                        disabled={
                          list.stores.length === 1 && list.stores.includes(s)
                        }
                        onChange={() =>
                          refresh(
                            list.storePolicy,
                            list.stores.includes(s)
                              ? list.stores.filter((v) => v !== s)
                              : [...list.stores, s],
                          )
                        }
                      />
                      {s}
                    </label>
                  ))}
                </div>
                <div className="button-row">
                  <button className="btn-soft" onClick={() => refresh()}>
                    <Icon name="bag" size={16} />
                    Refresh from plan
                  </button>
                  <button
                    className="icon-btn"
                    disabled={!!exporting}
                    onClick={() => doExport("pdf")}
                    aria-label="Export shopping list as PDF"
                    title="Download PDF"
                  >
                    <Icon name="download" />
                    PDF
                  </button>
                  <button
                    className="icon-btn"
                    disabled={!!exporting}
                    onClick={() => doExport("excel")}
                    aria-label="Export shopping list as Excel"
                    title="Download Excel"
                  >
                    XLSX
                  </button>
                </div>
              </div>
              {list.needsRefresh && (
                <div className="note-box">
                  <Icon name="info" />
                  Your plan or pantry changed. Refresh this list to update
                  quantities.
                </div>
              )}
              <div className="panel shopping-list">
                <div className="shopping-list-heading">
                  <h2>
                    Your shopping list{" "}
                    <span className="count">{list.items.length}</span>
                  </h2>
                  <span className="muted">{totals.purchased} checked off</span>
                </div>
                {list.items.map((i) => (
                  <div
                    className={`shopping-row ${i.purchased ? "purchased" : ""}`}
                    key={i.id}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Mark ${i.name || i.foodId} purchased`}
                      checked={i.purchased || false}
                      disabled={i.missing || i.count === 0}
                      onChange={() => togglePurchase(i)}
                    />
                    <span className="shopping-emoji">
                      {foods.find((f) => f.id === i.foodId)?.emoji || "🛒"}
                    </span>
                    <div className="shopping-item-name">
                      <strong>{i.name || i.foodId}</strong>
                      <small>
                        {i.missing
                          ? "Product or store price is missing"
                          : `${i.packageSize} ${i.unit} per package`}
                        {i.pantryUsed > 0 &&
                          ` · ${round(i.pantryUsed)} ${i.unit} from pantry`}
                      </small>
                    </div>
                    <Pill tone={i.store === "Monoprix" ? "rose" : "neutral"}>
                      {i.store || "Unpriced"}
                    </Pill>
                    <div className="package-count">
                      <label className="sr-only" htmlFor={`count-${i.id}`}>
                        Packages of {i.name}
                      </label>
                      <input
                        id={`count-${i.id}`}
                        type="number"
                        min="0"
                        max="999"
                        step="1"
                        disabled={i.purchased || i.missing}
                        value={i.count || 0}
                        onChange={(e) => {
                          const count = Number(e.target.value);
                          if (
                            Number.isInteger(count) &&
                            count >= 0 &&
                            count <= 999
                          )
                            setList((l) => ({
                              ...l,
                              items: l.items.map((x) =>
                                x.id === i.id ? { ...x, count } : x,
                              ),
                            }));
                        }}
                      />
                      <small>packs</small>
                    </div>
                    <div className="item-cost">
                      <strong>
                        {money((i.count || 0) * (i.unitPrice || 0))}
                      </strong>
                      <small>
                        {i.purchased
                          ? `${i.actualCount ?? i.count} bought · ${money(i.actualCost)} paid`
                          : `${money(i.unitPrice)} each`}
                      </small>
                    </div>
                    <button
                      className="icon-btn"
                      aria-label={`Remove ${i.name}`}
                      onClick={() => {
                        const removed = i;
                        setList((l) => ({
                          ...l,
                          items: l.items.filter((x) => x.id !== i.id),
                        }));
                        notify("Item removed.", () =>
                          setList((l) => ({
                            ...l,
                            items: [...l.items, removed],
                          })),
                        );
                      }}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                ))}
                <div className="shopping-total">
                  <span>
                    Actually spent <strong>{money(totals.actual)}</strong>
                  </span>
                  <span>
                    Estimated total <strong>{money(totals.estimated)}</strong>
                  </span>
                </div>
              </div>
              <p className="form-hint">
                Sample chain-level prices. You pay for whole packages;
                quantities already in your pantry are deducted. Availability is
                not tracked.
              </p>
            </>
          ) : (
            <div className="panel">
              <Empty
                emoji="🛍️"
                title="A fresh basket"
                text="Add items manually, or build a list when you have a meal plan."
                action={
                  <button
                    className="btn-primary"
                    onClick={() => setCustom(true)}
                  >
                    Add your first item
                  </button>
                }
              />
            </div>
          )}
        </>
      ) : (
        <>
          <div className="note-box">
            <Icon name="leaf" />
            <span>
              Use what you already have. Expired items are excluded from
              shopping deductions.
            </span>
          </div>
          <div className="pantry-grid">
            {user.pantry.map((p) => {
              const f = foods.find((f) => f.id === p.foodId),
                expired = p.expiry && p.expiry < today();
              return (
                <div className="panel pantry-card" key={p.id}>
                  <span className="pantry-emoji">{f?.emoji || "🫙"}</span>
                  <div>
                    <h3>{f?.name}</h3>
                    <strong>
                      {round(p.quantity, 1)} {p.unit}
                    </strong>
                    <p className={expired ? "field-error" : "muted"}>
                      {p.expiry
                        ? `${expired ? "Expired" : "Best before"} ${p.expiry}`
                        : "No expiry recorded"}
                    </p>
                  </div>
                  <button
                    className="icon-btn"
                    aria-label={`Edit pantry ${f?.name}`}
                    onClick={() => setPantryForm(p)}
                  >
                    <Icon name="edit" size={18} />
                  </button>
                </div>
              );
            })}
          </div>
          {!user.pantry.length && (
            <Empty
              emoji="🫙"
              title="What’s in your kitchen?"
              text="Add ingredients you already own to make your next shopping list go further."
            />
          )}
        </>
      )}
      <Dialog
        show={!!purchase}
        onHide={() => setPurchase(null)}
        title="Record purchase"
      >
        <form onSubmit={buy}>
          <p>
            {purchase?.name} · {purchase?.count} planned package(s)
          </p>
          <Field
            label="Packages purchased"
            name="actual-count"
            type="number"
            min="1"
            max="999"
            step="1"
            value={actualCount}
            required
            onChange={(e) => setActualCount(e.target.value)}
          />
          <Field
            label="Actual amount paid (TND)"
            name="paid"
            type="number"
            min="0"
            max="50000"
            step="0.001"
            value={actual}
            onChange={(e) => setActual(e.target.value)}
            required
          />
          {purchase?.foodId && (
            <label className="check-label">
              <input
                type="checkbox"
                checked={addPantry}
                onChange={(e) => setAddPantry(e.target.checked)}
              />
              Add the purchased quantity to my pantry
            </label>
          )}
          <button className="btn-primary full-width" type="submit">
            Confirm purchase <Icon name="check" />
          </button>
        </form>
      </Dialog>
      <Dialog
        show={!!pantryForm}
        onHide={() => setPantryForm(null)}
        title={pantryForm?.id ? "Edit pantry food" : "Add to your pantry"}
      >
        {pantryForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = foods.find((f) => f.id === pantryForm.foodId);
              updateUser((u) => ({
                ...u,
                pantry: pantryForm.id
                  ? u.pantry.map((p) =>
                      p.id === pantryForm.id
                        ? {
                            ...pantryForm,
                            quantity: Number(pantryForm.quantity),
                          }
                        : p,
                    )
                  : u.pantry.some((p) => p.foodId === f.id)
                    ? u.pantry.map((p) =>
                        p.foodId === f.id
                          ? {
                              ...p,
                              quantity:
                                p.quantity + Number(pantryForm.quantity),
                              expiry: pantryForm.expiry,
                            }
                          : p,
                      )
                    : [
                        ...u.pantry,
                        {
                          ...pantryForm,
                          id: uid(),
                          quantity: Number(pantryForm.quantity),
                          unit: f.unit,
                        },
                      ],
                shopping: u.shopping
                  ? { ...u.shopping, needsRefresh: true }
                  : null,
              }));
              setPantryForm(null);
              notify("Pantry updated.");
            }}
          >
            <Field label="Food" id="pantry-food">
              <select
                id="pantry-food"
                value={pantryForm.foodId}
                disabled={!!pantryForm.id}
                onChange={(e) =>
                  setPantryForm({ ...pantryForm, foodId: e.target.value })
                }
              >
                {foods.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.unit})
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={`Quantity (${foods.find((f) => f.id === pantryForm.foodId)?.unit})`}
              name="pantry-qty"
              type="number"
              min="0"
              max="100000"
              step="0.1"
              value={pantryForm.quantity}
              required
              onChange={(e) =>
                setPantryForm({ ...pantryForm, quantity: e.target.value })
              }
            />
            <Field
              label="Best before (optional)"
              name="pantry-expiry"
              type="date"
              value={pantryForm.expiry || ""}
              onChange={(e) =>
                setPantryForm({ ...pantryForm, expiry: e.target.value })
              }
            />
            <div className="dialog-actions">
              {pantryForm.id && (
                <button
                  type="button"
                  className="btn-danger-soft"
                  onClick={() => {
                    const before = user.pantry;
                    updateUser({
                      pantry: user.pantry.filter((p) => p.id !== pantryForm.id),
                    });
                    setPantryForm(null);
                    notify("Pantry item removed.", () =>
                      updateUser({ pantry: before }),
                    );
                  }}
                >
                  Remove
                </button>
              )}
              <button type="submit" className="btn-primary">
                Save pantry
              </button>
            </div>
          </form>
        )}
      </Dialog>
      <Dialog
        show={custom}
        onHide={() => setCustom(false)}
        title="Add a shopping item"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.target);
            const item = {
              id: uid(),
              name: f.get("name"),
              store: f.get("store"),
              count: Number(f.get("count")),
              packageSize: 1,
              unit: "item",
              unitPrice: toMillimes(f.get("price")),
              custom: true,
              purchased: false,
              actualCost: null,
            };
            updateUser((u) => ({
              ...u,
              shopping: {
                ...(u.shopping || {
                  week: weekStart(),
                  budget: toMillimes(u.profile?.budget || 120),
                  stores: user.profile?.stores || storeNames,
                  storePolicy: "multiple",
                  createdAt: today(),
                }),
                items: [...(u.shopping?.items || []), item],
              },
            }));
            setCustom(false);
            notify("Item added to your basket.");
          }}
        >
          <Field label="Item name" name="name" required maxLength="80" />
          <div className="form-grid">
            <Field
              label="Number of items"
              name="count"
              type="number"
              min="1"
              max="999"
              defaultValue="1"
              required
            />
            <Field
              label="Price per item (TND)"
              name="price"
              type="number"
              min="0"
              max="50000"
              step="0.001"
              required
            />
          </div>
          <Field label="Store" id="custom-store">
            <select name="store" id="custom-store">
              {storeNames.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <button className="btn-primary full-width" type="submit">
            Add item
          </button>
        </form>
      </Dialog>
      <Dialog
        show={budgetOpen}
        onHide={() => setBudgetOpen(false)}
        title="Make room in your budget"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setList((l) => ({ ...l, budget: toMillimes(newBudget) }));
            setBudgetOpen(false);
            notify("Shopping budget updated.");
          }}
        >
          <Field
            label="New weekly budget (TND)"
            name="budget"
            type="number"
            min="10"
            max="5000"
            step="0.001"
            value={newBudget}
            onChange={(e) => setNewBudget(Number(e.target.value))}
            required
          />
          <button className="btn-primary full-width" type="submit">
            Save budget
          </button>
        </form>
      </Dialog>
      <Dialog
        show={decision}
        onHide={() => setDecision(false)}
        title="Let’s make your basket fit"
      >
        <p>
          Your basket is above its budget. Choose how you’d like to adjust it.
        </p>
        <div className="stack-buttons">
          <button className="btn-primary" onClick={cheaper}>
            Look for cheaper store prices
          </button>
          <button
            className="btn-soft"
            onClick={() => {
              setDecision(false);
              setBudgetOpen(true);
            }}
          >
            Increase my budget
          </button>
        </div>
        <p className="form-hint">
          The demo compares prices for the same ingredients in your selected
          stores. Alternative ingredient suggestions will come with meal
          planning.
        </p>
      </Dialog>
      <Dialog
        show={noCheaper}
        onHide={() => setNoCheaper(false)}
        title="A little more budget is needed"
      >
        <p>
          The sample catalogue has no further price substitutions that bring
          this list within budget. Increase your budget or edit quantities in
          your basket.
        </p>
        <button
          className="btn-primary full-width"
          onClick={() => {
            setNoCheaper(false);
            setNewBudget(Math.ceil((totals?.estimated || 0) / 1000));
            setBudgetOpen(true);
          }}
        >
          Choose a new budget
        </button>
      </Dialog>
      <Dialog
        show={history}
        onHide={() => setHistory(false)}
        title="Shopping history"
      >
        {(user.shoppingHistory || []).length ? (
          (user.shoppingHistory || []).map((l, i) => (
            <details className="history-entry" key={i}>
              <summary>
                {l.week} · {money(shoppingTotals(l.items).estimated)}
              </summary>
              {l.items.map((item) => (
                <p key={item.id}>
                  {item.name} · {item.count} packages · {money(item.unitPrice)}{" "}
                  each
                </p>
              ))}
            </details>
          ))
        ) : (
          <Empty
            title="Your first basket"
            text="Refreshing a list keeps its previous quantities and prices here."
          />
        )}
      </Dialog>
    </>
  );
}
