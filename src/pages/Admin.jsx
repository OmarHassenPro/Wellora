import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import {
  PageHeading,
  Icon,
  Pill,
  Field,
  Dialog,
  Confirm,
} from "../components/UI";
import { foods, stores } from "../data/catalog";
import {
  uid,
  today,
  money,
  toMillimes,
  recipeNutrition,
  round,
} from "../lib/core";
import { removePhoto } from "../lib/photos";
export default function Admin() {
  const { user, db, setDb, notify } = useApp();
  const [tab, setTab] = useState("overview"),
    [search, setSearch] = useState(""),
    [product, setProduct] = useState(null),
    [recipe, setRecipe] = useState(null),
    [deleteTarget, setDeleteTarget] = useState(null),
    [report, setReport] = useState(null),
    [error, setError] = useState("");
  if (user.role !== "admin") return <Navigate to="/today" replace />;
  const users = db.users.filter((u) => u.role !== "admin"),
    foodLogCount = users.reduce((n, u) => n + u.logs.length, 0),
    stats = [
      ["users", "Member profiles", users.length],
      ["food", "Meals logged", foodLogCount],
      ["bag", "Catalogue products", db.products.length],
      [
        "chart",
        "Check-ins recorded",
        users.reduce((n, u) => n + u.progress.length, 0),
      ],
    ];
  function saveProduct(e) {
    e.preventDefault();
    const prices = Object.fromEntries(
      stores.map((s) => [s, toMillimes(product.prices[s])]),
    );
    const old = db.products.find((p) => p.id === product.id);
    const next = {
      ...product,
      id: product.id || uid(),
      packageSize: Number(product.packageSize),
      prices,
      source: "Manual demo entry",
      updatedAt: today(),
      history: [
        ...(old?.history || []),
        ...(old
          ? [
              {
                date: today(),
                prices: old.prices,
                packageSize: old.packageSize,
              },
            ]
          : []),
      ],
    };
    setDb((d) => ({
      ...d,
      products: old
        ? d.products.map((p) => (p.id === old.id ? next : p))
        : [...d.products, next],
    }));
    setProduct(null);
    notify(
      "Product and price history saved. Existing shopping snapshots are kept.",
    );
  }
  function saveRecipe(e) {
    e.preventDefault();
    if (
      !recipe.ingredients.length ||
      recipe.ingredients.some((i) => i.quantity <= 0)
    ) {
      setError("Add at least one ingredient with a positive amount.");
      return;
    }
    const steps = recipe.instructionsText
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!steps.length) {
      setError("Add at least one cooking instruction.");
      return;
    }
    const next = {
      ...recipe,
      id: recipe.id || uid(),
      instructions: steps,
      source: "Admin demo recipe",
      author: user.id,
      reviewer: user.id,
    };
    delete next.instructionsText;
    setDb((d) => ({
      ...d,
      recipes: recipe.id
        ? d.recipes.map((r) => (r.id === recipe.id ? next : r))
        : [...d.recipes, next],
    }));
    setRecipe(null);
    notify("Recipe saved. Existing plan snapshots remain unchanged.");
  }
  function openRecipe(r) {
    setError("");
    setRecipe(
      r
        ? { ...structuredClone(r), instructionsText: r.instructions.join("\n") }
        : {
            name: "",
            emoji: "🥣",
            description: "",
            category: "Lunch",
            time: 20,
            servings: 1,
            tags: [],
            ingredients: [{ foodId: "chickpea", quantity: 100 }],
            instructionsText: "",
            reviewStatus: "approved",
          },
    );
  }
  return (
    <>
      <PageHeading
        eyebrow="WELLORA ADMINISTRATION"
        title="A little care behind the scenes."
        description="Manage the sample catalogue and the people using this local demo."
        action={
          <Pill tone="amber">
            <Icon name="shield" size={14} />
            Demo administration
          </Pill>
        }
      />
      <div className="tab-row">
        {["overview", "accounts", "products", "recipes", "reports"].map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            onClick={() => {
              setTab(t);
              setSearch("");
            }}
          >
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {tab === "overview" ? (
        <>
          <div className="metric-grid">
            {stats.map(([icon, label, value]) => (
              <section className="panel metric-card" key={label}>
                <span className="icon-tile">
                  <Icon name={icon} />
                </span>
                <span>{label}</span>
                <strong>{value}</strong>
                <small>Calculated from local records</small>
              </section>
            ))}
          </div>
          <section className="panel admin-overview">
            <h2>Your workspace at a glance</h2>
            <div className="overview-line">
              <span>Active member profiles</span>
              <strong>
                {users.filter((u) => u.status === "active").length}
              </strong>
            </div>
            <div className="overview-line">
              <span>Suspended profiles</span>
              <strong>
                {users.filter((u) => u.status === "suspended").length}
              </strong>
            </div>
            <div className="overview-line">
              <span>Recipes awaiting review</span>
              <strong>
                {db.recipes.filter((r) => r.reviewStatus === "pending").length}
              </strong>
            </div>
            <div className="overview-line">
              <span>Open reports</span>
              <strong>
                {db.reports.filter((r) => r.status === "open").length}
              </strong>
            </div>
            <div className="note-box">
              <Icon name="info" />
              All statistics reflect the local demo records. Account and role
              checks here are UI demonstrations; the future server must enforce
              authorization.
            </div>
          </section>
        </>
      ) : (
        <>
          <div className="filter-toolbar">
            <div className="search-input">
              <Icon name="search" />
              <input
                aria-label={`Search ${tab}`}
                placeholder={`Search ${tab}…`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {tab === "products" && (
              <button
                className="btn-primary"
                onClick={() =>
                  setProduct({
                    name: "",
                    brand: "",
                    foodId: "",
                    packageSize: 500,
                    unit: "g",
                    prices: { Carrefour: 0, Monoprix: 0 },
                    enabled: true,
                  })
                }
              >
                <Icon name="plus" size={16} />
                Add product
              </button>
            )}
            {tab === "recipes" && (
              <button className="btn-primary" onClick={() => openRecipe()}>
                <Icon name="plus" size={16} />
                Add recipe
              </button>
            )}
          </div>
          <div className="panel table-wrap">
            <table className="data-table">
              {tab === "accounts" && (
                <>
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Email</th>
                      <th>Status</th>
                      <th>Joined</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users
                      .filter((u) =>
                        `${u.firstName} ${u.lastName} ${u.email}`
                          .toLowerCase()
                          .includes(search.toLowerCase()),
                      )
                      .map((u) => (
                        <tr key={u.id}>
                          <td>
                            <strong>
                              {u.firstName} {u.lastName}
                            </strong>
                            <small>
                              {u.id === "demo"
                                ? "Fictional sample profile"
                                : "Local demo profile"}
                            </small>
                          </td>
                          <td>{u.email}</td>
                          <td>
                            <Pill
                              tone={u.status === "active" ? "green" : "amber"}
                            >
                              {u.status}
                            </Pill>
                          </td>
                          <td>{u.createdAt}</td>
                          <td>
                            <div className="button-row">
                              <button
                                className="btn-soft small-button"
                                onClick={() => {
                                  setDb((d) => ({
                                    ...d,
                                    users: d.users.map((x) =>
                                      x.id === u.id
                                        ? {
                                            ...x,
                                            status:
                                              x.status === "active"
                                                ? "suspended"
                                                : "active",
                                          }
                                        : x,
                                    ),
                                  }));
                                  notify("Account status updated.");
                                }}
                              >
                                {u.status === "active" ? "Suspend" : "Restore"}
                              </button>
                              <button
                                className="icon-btn"
                                aria-label={`Delete ${u.email}`}
                                onClick={() =>
                                  setDeleteTarget({ type: "account", data: u })
                                }
                              >
                                <Icon name="trash" size={16} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </>
              )}
              {tab === "products" && (
                <>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Package</th>
                      <th>Carrefour</th>
                      <th>Monoprix</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.products
                      .filter((p) =>
                        p.name.toLowerCase().includes(search.toLowerCase()),
                      )
                      .map((p) => (
                        <tr key={p.id}>
                          <td>
                            <strong>{p.name}</strong>
                            <small>
                              {p.brand} · {p.updatedAt}
                            </small>
                          </td>
                          <td>
                            {p.packageSize} {p.unit}
                          </td>
                          <td>{money(p.prices.Carrefour)}</td>
                          <td>{money(p.prices.Monoprix)}</td>
                          <td>
                            <Pill tone={p.enabled ? "green" : "neutral"}>
                              {p.enabled ? "Enabled" : "Hidden"}
                            </Pill>
                          </td>
                          <td>
                            <div className="button-row">
                              <button
                                className="icon-btn"
                                aria-label={`Edit product ${p.name}`}
                                onClick={() =>
                                  setProduct({
                                    ...p,
                                    prices: Object.fromEntries(
                                      stores.map((s) => [
                                        s,
                                        p.prices[s] / 1000,
                                      ]),
                                    ),
                                  })
                                }
                              >
                                <Icon name="edit" size={17} />
                              </button>
                              <button
                                className="icon-btn"
                                aria-label={`Delete product ${p.name}`}
                                onClick={() =>
                                  setDeleteTarget({ type: "product", data: p })
                                }
                              >
                                <Icon name="trash" size={17} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </>
              )}
              {tab === "recipes" && (
                <>
                  <thead>
                    <tr>
                      <th>Recipe</th>
                      <th>Meal</th>
                      <th>Per serving</th>
                      <th>Review</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.recipes
                      .filter((r) =>
                        r.name.toLowerCase().includes(search.toLowerCase()),
                      )
                      .map((r) => (
                        <tr key={r.id}>
                          <td>
                            <strong>
                              {r.emoji} {r.name}
                            </strong>
                          </td>
                          <td>{r.category}</td>
                          <td>
                            {round(recipeNutrition(r, foods).calories)} kcal
                          </td>
                          <td>
                            <Pill
                              tone={
                                r.reviewStatus === "approved"
                                  ? "green"
                                  : "amber"
                              }
                            >
                              {r.reviewStatus}
                            </Pill>
                          </td>
                          <td>
                            <div className="button-row">
                              <button
                                className="icon-btn"
                                aria-label={`Edit recipe ${r.name}`}
                                onClick={() => openRecipe(r)}
                              >
                                <Icon name="edit" size={17} />
                              </button>
                              <button
                                className="icon-btn"
                                aria-label={`Delete recipe ${r.name}`}
                                onClick={() =>
                                  setDeleteTarget({ type: "recipe", data: r })
                                }
                              >
                                <Icon name="trash" size={17} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </>
              )}
              {tab === "reports" && (
                <>
                  <thead>
                    <tr>
                      <th>Reported item</th>
                      <th>Reason</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.reports
                      .filter((r) =>
                        `${r.target} ${r.reason}`
                          .toLowerCase()
                          .includes(search.toLowerCase()),
                      )
                      .map((r) => (
                        <tr key={r.id}>
                          <td>
                            <strong>{r.target}</strong>
                            <small>From {r.reporter}</small>
                          </td>
                          <td>{r.reason}</td>
                          <td>{r.date}</td>
                          <td>
                            <Pill
                              tone={r.status === "open" ? "amber" : "green"}
                            >
                              {r.status}
                            </Pill>
                          </td>
                          <td>
                            <button
                              className="btn-soft small-button"
                              onClick={() => setReport(r)}
                            >
                              Review
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </>
              )}
            </table>
          </div>
        </>
      )}
      <Dialog
        show={!!product}
        onHide={() => setProduct(null)}
        title={product?.id ? "Edit catalogue product" : "Add catalogue product"}
        wide
      >
        {product && (
          <form onSubmit={saveProduct}>
            <div className="form-grid">
              <Field
                label="Product name"
                name="product-name"
                value={product.name}
                maxLength="100"
                required
                onChange={(e) =>
                  setProduct({ ...product, name: e.target.value })
                }
              />
              <Field
                label="Brand"
                name="product-brand"
                value={product.brand}
                maxLength="60"
                onChange={(e) =>
                  setProduct({ ...product, brand: e.target.value })
                }
              />
              <Field
                label="Package size"
                name="package-size"
                type="number"
                min="1"
                max="100000"
                value={product.packageSize}
                required
                onChange={(e) =>
                  setProduct({
                    ...product,
                    packageSize: Number(e.target.value),
                  })
                }
              />
              <Field label="Ingredient mapping" id="ingredient-mapping">
                <select
                  id="ingredient-mapping"
                  value={product.foodId}
                  onChange={(e) => {
                    const f = foods.find((f) => f.id === e.target.value);
                    setProduct({
                      ...product,
                      foodId: e.target.value,
                      unit: f?.unit || "g",
                    });
                  }}
                >
                  <option value="">Unmapped catalogue item</option>
                  {foods.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.unit})
                    </option>
                  ))}
                </select>
              </Field>
              {stores.map((s) => (
                <Field
                  key={s}
                  label={`${s} price (TND)`}
                  name={`price-${s}`}
                  type="number"
                  min="0"
                  max="50000"
                  step="0.001"
                  required
                  value={product.prices[s]}
                  onChange={(e) =>
                    setProduct({
                      ...product,
                      prices: {
                        ...product.prices,
                        [s]: Number(e.target.value),
                      },
                    })
                  }
                />
              ))}
            </div>
            <label className="check-label">
              <input
                type="checkbox"
                checked={product.enabled}
                onChange={(e) =>
                  setProduct({ ...product, enabled: e.target.checked })
                }
              />
              Enabled in the catalogue
            </label>
            <p className="form-hint">
              Prices belong to the retailer chain. No branch availability is
              tracked. Shopping lists retain their saved prices.
            </p>
            {product.history?.length > 0 && (
              <details className="history-entry">
                <summary>Earlier prices ({product.history.length})</summary>
                {product.history.map((h, i) => (
                  <p key={i}>
                    {h.date} · Carrefour {money(h.prices.Carrefour)} · Monoprix{" "}
                    {money(h.prices.Monoprix)}
                  </p>
                ))}
              </details>
            )}
            <button type="submit" className="btn-primary">
              Save product
            </button>
          </form>
        )}
      </Dialog>
      <Dialog
        show={!!recipe}
        onHide={() => setRecipe(null)}
        title={recipe?.id ? "Edit sample recipe" : "Add sample recipe"}
        wide
      >
        {recipe && (
          <form onSubmit={saveRecipe}>
            <div className="form-grid">
              <Field
                label="Recipe name"
                name="recipe-name"
                value={recipe.name}
                required
                maxLength="100"
                onChange={(e) => setRecipe({ ...recipe, name: e.target.value })}
              />
              <Field
                label="Dish emoji"
                name="recipe-emoji"
                value={recipe.emoji}
                required
                maxLength="8"
                onChange={(e) =>
                  setRecipe({ ...recipe, emoji: e.target.value })
                }
              />
              <Field label="Category" id="recipe-category">
                <select
                  id="recipe-category"
                  value={recipe.category}
                  onChange={(e) =>
                    setRecipe({ ...recipe, category: e.target.value })
                  }
                >
                  {["Breakfast", "Lunch", "Dinner", "Snack"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field
                label="Total time (minutes)"
                name="recipe-time"
                type="number"
                min="1"
                max="600"
                value={recipe.time}
                required
                onChange={(e) =>
                  setRecipe({ ...recipe, time: Number(e.target.value) })
                }
              />
              <Field
                label="Servings"
                name="recipe-servings"
                type="number"
                min="1"
                max="20"
                value={recipe.servings}
                required
                onChange={(e) =>
                  setRecipe({ ...recipe, servings: Number(e.target.value) })
                }
              />
              <Field label="Review status" id="review-status">
                <select
                  id="review-status"
                  value={recipe.reviewStatus}
                  onChange={(e) =>
                    setRecipe({ ...recipe, reviewStatus: e.target.value })
                  }
                >
                  {["approved", "pending", "rejected"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field
              label="Short description"
              name="recipe-description"
              value={recipe.description}
              maxLength="200"
              onChange={(e) =>
                setRecipe({ ...recipe, description: e.target.value })
              }
            />
            <h3>Ingredients</h3>
            {recipe.ingredients.map((i, index) => (
              <div className="food-builder-row" key={index}>
                <select
                  aria-label={`Ingredient ${index + 1}`}
                  value={i.foodId}
                  onChange={(e) =>
                    setRecipe({
                      ...recipe,
                      ingredients: recipe.ingredients.map((x, j) =>
                        j === index ? { ...x, foodId: e.target.value } : x,
                      ),
                    })
                  }
                >
                  {foods.map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.name} ({f.unit})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  aria-label={`Ingredient ${index + 1} quantity`}
                  min="0.1"
                  max="10000"
                  step="0.1"
                  required
                  value={i.quantity}
                  onChange={(e) =>
                    setRecipe({
                      ...recipe,
                      ingredients: recipe.ingredients.map((x, j) =>
                        j === index
                          ? { ...x, quantity: Number(e.target.value) }
                          : x,
                      ),
                    })
                  }
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ingredient ${index + 1}`}
                  onClick={() =>
                    setRecipe({
                      ...recipe,
                      ingredients: recipe.ingredients.filter(
                        (_, j) => j !== index,
                      ),
                    })
                  }
                >
                  <Icon name="close" />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="text-button"
              onClick={() =>
                setRecipe({
                  ...recipe,
                  ingredients: [
                    ...recipe.ingredients,
                    { foodId: "apple", quantity: 100 },
                  ],
                })
              }
            >
              + Add ingredient
            </button>
            <Field
              label="Cooking steps (one per line)"
              id="recipe-instructions"
            >
              <textarea
                id="recipe-instructions"
                rows="5"
                required
                value={recipe.instructionsText}
                onChange={(e) =>
                  setRecipe({ ...recipe, instructionsText: e.target.value })
                }
              />
            </Field>
            <div className="note-box">
              Calculated from ingredients:{" "}
              {round(recipeNutrition(recipe, foods).calories)} kcal per serving.
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="btn-primary" type="submit">
              Save recipe
            </button>
          </form>
        )}
      </Dialog>
      <Dialog
        show={!!report}
        onHide={() => setReport(null)}
        title="Review report"
      >
        {report && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setDb((d) => ({
                ...d,
                reports: d.reports.map((r) =>
                  r.id === report.id
                    ? { ...report, reviewer: user.id, reviewedAt: today() }
                    : r,
                ),
              }));
              setReport(null);
              notify("Report review saved.");
            }}
          >
            <h3>{report.target}</h3>
            <p>{report.reason}</p>
            <Field label="Status" id="report-status">
              <select
                id="report-status"
                value={report.status}
                onChange={(e) =>
                  setReport({ ...report, status: e.target.value })
                }
              >
                {["open", "reviewing", "resolved", "dismissed"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="Resolution notes" id="report-notes">
              <textarea
                id="report-notes"
                rows="3"
                required={["resolved", "dismissed"].includes(report.status)}
                value={report.notes}
                onChange={(e) =>
                  setReport({ ...report, notes: e.target.value })
                }
              />
            </Field>
            <button className="btn-primary" type="submit">
              Save review
            </button>
          </form>
        )}
      </Dialog>
      <Confirm
        show={!!deleteTarget}
        onHide={() => setDeleteTarget(null)}
        title={`Remove ${deleteTarget?.type || "record"}?`}
        text={
          deleteTarget?.type === "account"
            ? "This removes the demo account and its associated local records and photos."
            : "Existing logs and plan snapshots are kept. Future shopping or recipe choices may need updating."
        }
        button="Remove record"
        onConfirm={async () => {
          const { type, data } = deleteTarget;
          if (type === "account")
            await Promise.all(
              [data.profile?.avatar, ...data.progress.map((p) => p.photo)]
                .filter(Boolean)
                .map(removePhoto),
            );
          const key = {
            account: "users",
            product: "products",
            recipe: "recipes",
          }[type];
          setDb((d) => ({
            ...d,
            [key]: d[key].filter((x) => x.id !== data.id),
          }));
          notify("Record removed.");
        }}
      />
    </>
  );
}
