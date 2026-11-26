import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { useApp } from "../context/AppContext";
import RecipeArtwork from "../components/RecipeArtwork";
import { Dialog, Empty, Field, PageHeading, Pill } from "../components/UI";
import { api, post } from "../lib/api";
import { money, toMillimes } from "../lib/core";

const tabs = [
  "Overview",
  "Accounts",
  "Products",
  "Recipes",
  "Ingredient links",
  "Reports",
];
const blankProduct = {
  name: "",
  store: "Carrefour",
  category: "",
  price: "",
  quantity: "",
  unit: "g",
  validFrom: "",
  validUntil: "",
  reason: "",
};

export default function Admin() {
  const { user, db, refreshCatalogue, notify } = useApp();
  const [tab, setTab] = useState("Overview");
  const [data, setData] = useState(null);
  const [products, setProducts] = useState(null);
  const [links, setLinks] = useState(null);
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState("");
  const [dataError, setDataError] = useState("");
  const [busy, setBusy] = useState(false);
  const isAdmin = user.role === "admin";

  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    setDataError("");
    api("/admin", { signal: controller.signal })
      .then(setData)
      .catch((error) => {
        if (error.name !== "AbortError") setDataError(error.message);
      });
    return () => controller.abort();
  }, [isAdmin, version]);
  useEffect(() => {
    if (!isAdmin || tab !== "Products") return;
    const controller = new AbortController();
    setProducts(null);
    const timer = setTimeout(
      () =>
        api(`/catalogue/products?${new URLSearchParams({ q: filter, page })}`, {
          signal: controller.signal,
        })
          .then(setProducts)
          .catch((error) => {
            if (error.name !== "AbortError") setDataError(error.message);
          }),
      150,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isAdmin, tab, filter, page, version]);
  useEffect(() => {
    if (!isAdmin || tab !== "Ingredient links") return;
    const controller = new AbortController();
    api("/catalogue/ingredient-links", { signal: controller.signal })
      .then(({ links }) => setLinks(links))
      .catch((error) => {
        if (error.name !== "AbortError") setDataError(error.message);
      });
    return () => controller.abort();
  }, [isAdmin, tab]);

  if (!isAdmin) return <Navigate to="/today" replace />;
  const matching = (array, key = "name") =>
    array.filter((row) =>
      row[key]?.toLowerCase().includes(filter.trim().toLowerCase()),
    );
  function open(fields) {
    setError("");
    setDialog(fields);
  }
  function update(key, value) {
    setDialog({ ...dialog, [key]: value });
  }
  function chooseTab(name) {
    setTab(name);
    setPage(1);
    setFilter("");
  }
  async function store(event) {
    event.preventDefault();
    const { kind, ...fields } = dialog;
    setBusy(true);
    setError("");
    try {
      const body =
        kind === "product"
          ? {
              ...fields,
              millimes: toMillimes(fields.price),
              quantity: Number(fields.quantity),
              validFrom: fields.validFrom || null,
              validUntil: fields.validUntil || null,
            }
          : fields;
      await post(`/admin/${kind}`, body);
      setVersion((previous) => previous + 1);
      if (kind === "recipe") await refreshCatalogue();
      setDialog(null);
      notify("Administration change saved.");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeading
        title="Administration"
        description="Manage account access, review recipes and check the grocery catalogue."
      />
      <div className="tab-row">
        {tabs.map((name) => (
          <button
            key={name}
            aria-pressed={tab === name}
            className={tab === name ? "active" : ""}
            onClick={() => chooseTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {dataError && (
        <p role="alert" className="form-error">
          {dataError}
        </p>
      )}
      {!data && !dataError && (
        <p role="status">Loading administration records…</p>
      )}
      {data && tab === "Overview" && (
        <div className="admin-overview">
          {[
            ["Member accounts", data.users.length],
            ["Recipe records", data.counts.recipes],
            ["Products", data.counts.products],
            ["Meals logged", data.counts.meals],
            ["Check-ins", data.counts.checkins],
            ["Activities", data.counts.activities],
          ].map(([label, count]) => (
            <section className="panel" key={label}>
              <span>{label}</span>
              <strong>{count.toLocaleString("en-GB")}</strong>
            </section>
          ))}
        </div>
      )}
      {!["Overview", "Reports"].includes(tab) && (
        <div className="action-row mb-3">
          <Field
            label={`Search ${tab.toLowerCase()}`}
            name="admin-search"
            value={filter}
            onChange={(event) => {
              setFilter(event.target.value);
              setPage(1);
            }}
          />
          {tab === "Products" && (
            <button
              className="btn-primary"
              onClick={() => open({ kind: "product", ...blankProduct })}
            >
              Add product
            </button>
          )}
        </div>
      )}
      {data && tab === "Accounts" && (
        <section className="panel shopping-table">
          {matching(data.users, "username").map((account) => (
            <article key={account.id} className="shopping-record">
              <div>
                <h3>
                  {account.firstName} {account.lastName}
                </h3>
                <p>
                  @{account.username} · {account.email}
                </p>
                <Pill>{account.status}</Pill>{" "}
                {account.demo && <Pill>Shared classroom account</Pill>}
              </div>
              <div className="action-row">
                {account.status !== "deleted" && (
                  <button
                    className="btn-soft"
                    onClick={() =>
                      open({
                        kind: "account",
                        id: account.id,
                        action:
                          account.status === "active" ? "suspended" : "active",
                        name: account.username,
                      })
                    }
                  >
                    {account.status === "active" ? "Suspend" : "Restore access"}
                  </button>
                )}
                {!account.demo && (
                  <button
                    className="btn-danger-soft"
                    onClick={() =>
                      open({
                        kind: "account",
                        id: account.id,
                        action: "delete",
                        name: account.username,
                      })
                    }
                  >
                    Delete account
                  </button>
                )}
              </div>
            </article>
          ))}
          {!matching(data.users, "username").length && (
            <p>No accounts match.</p>
          )}
        </section>
      )}
      {tab === "Products" && !products && !dataError && (
        <p role="status">Loading product records…</p>
      )}
      {tab === "Products" && products && (
        <>
          <section className="panel shopping-table">
            {products.products.map((product) => (
              <article key={product.id} className="shopping-record">
                <div>
                  <h3>{product.name}</h3>
                  <p>
                    {product.store} · {product.category} ·{" "}
                    {product.price === null
                      ? "Price unavailable"
                      : money(product.price)}
                  </p>
                  <small>
                    {product.priceDetails?.kind === "dated-promotion"
                      ? `Dated promotion · ${product.priceDetails.flyer}`
                      : product.currentEstimate
                        ? "Usable price basis"
                        : "Price basis unverified"}
                  </small>
                  {product.priceHistory?.length > 0 && (
                    <details>
                      <summary>
                        Price history ({product.priceHistory.length})
                      </summary>
                      {product.priceHistory.map((entry, index) => (
                        <p key={index}>
                          {entry.prior?.millimes == null
                            ? "Price unavailable"
                            : money(entry.prior.millimes)}
                          {" · "}
                          {entry.reason}
                        </p>
                      ))}
                    </details>
                  )}
                </div>
                <div className="action-row">
                  <button
                    className="btn-soft"
                    onClick={() =>
                      open({
                        ...blankProduct,
                        kind: "product",
                        id: product.id,
                        name: product.name,
                        store: product.store,
                        category: product.category || "",
                        price:
                          product.price == null ? "" : product.price / 1000,
                        quantity: product.packageSize ?? "",
                        unit: product.unit || "g",
                        validFrom: product.priceDetails?.validFrom || "",
                        validUntil: product.priceDetails?.validUntil || "",
                      })
                    }
                  >
                    Verify price
                  </button>
                  <button
                    className="text-button"
                    onClick={() =>
                      open({
                        kind: "product/hide",
                        id: product.id,
                        name: product.name,
                      })
                    }
                  >
                    Hide
                  </button>
                </div>
              </article>
            ))}
            {!products.total && <p>No matching product names.</p>}
          </section>
          <div className="action-row mt-3">
            <button
              className="btn-soft"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Previous page
            </button>
            <span>Page {page}</span>
            <button
              className="btn-soft"
              disabled={page * 50 >= products.total}
              onClick={() => setPage(page + 1)}
            >
              Next page
            </button>
          </div>
        </>
      )}
      {tab === "Recipes" && (
        <section className="panel shopping-table">
          {matching(db.recipes).map((recipe) => (
            <article className="shopping-record" key={recipe.id}>
              <div className="admin-recipe-summary">
                <span className="food-log-emoji">
                  <RecipeArtwork recipe={recipe} />
                </span>
                <div>
                  <h3>{recipe.name}</h3>
                  <p>
                    {recipe.id} · {recipe.category} · {recipe.reviewStatus}
                  </p>
                </div>
              </div>
              <button
                className="btn-soft"
                onClick={() =>
                  open({
                    kind: "recipe",
                    id: recipe.id,
                    name: recipe.name,
                    reviewStatus: recipe.reviewStatus,
                    reason: "",
                  })
                }
              >
                Review
              </button>
            </article>
          ))}
          {!matching(db.recipes).length && <p>No matching recipe names.</p>}
        </section>
      )}
      {tab === "Ingredient links" && !links && !dataError && (
        <p role="status">Loading ingredient links…</p>
      )}
      {tab === "Ingredient links" && links && (
        <section className="panel shopping-table">
          {matching(links, "ingredientId").map((link) => (
            <article key={link.key} className="shopping-record">
              <div>
                <h3>{link.ingredientId.replaceAll("_", " ")}</h3>
                <p>
                  {link.unit} · {link.basis}
                </p>
              </div>
              <Pill tone={link.status === "reviewed_basis" ? "green" : "amber"}>
                {link.status.replaceAll("_", " ")} · {link.candidates.length}{" "}
                candidate(s)
              </Pill>
            </article>
          ))}
          {!matching(links, "ingredientId").length && (
            <p>No ingredient IDs match.</p>
          )}
        </section>
      )}
      {data &&
        tab === "Reports" &&
        (data.reports.length ? (
          <section className="panel shopping-table">
            {data.reports.map((report) => (
              <article key={report.id} className="shopping-record">
                <div>
                  <h3>{report.subject}</h3>
                  <p>{report.reason}</p>
                  <small>
                    {report.date} · {report.status}
                  </small>
                </div>
                <button
                  className="btn-soft"
                  onClick={() =>
                    open({
                      kind: "report",
                      id: report.id,
                      name: report.subject,
                      status: report.status,
                      notes: report.notes || "",
                    })
                  }
                >
                  Review report
                </button>
              </article>
            ))}
          </section>
        ) : (
          <Empty
            title="No reports yet"
            text="Reports filed from recipe details appear here."
          />
        ))}
      <Dialog
        show={Boolean(dialog)}
        onHide={() => setDialog(null)}
        title={
          dialog?.kind === "product"
            ? "Product and price"
            : dialog?.name || "Review"
        }
      >
        {dialog && (
          <form onSubmit={store}>
            {dialog.kind === "product" && (
              <>
                <Field
                  label="Product name"
                  name="product-name"
                  value={dialog.name}
                  onChange={(event) => update("name", event.target.value)}
                  required
                />
                <div className="form-grid">
                  <Field label="Store" id="admin-store">
                    <select
                      id="admin-store"
                      value={dialog.store}
                      disabled={Boolean(dialog.id)}
                      onChange={(event) => update("store", event.target.value)}
                    >
                      <option>Carrefour</option>
                      <option>Monoprix</option>
                    </select>
                  </Field>
                  <Field
                    label="Category key"
                    name="admin-category"
                    value={dialog.category}
                    onChange={(event) => update("category", event.target.value)}
                    required
                  />
                  <Field
                    label="Price in TND"
                    name="admin-price"
                    type="number"
                    min=".001"
                    step=".001"
                    value={dialog.price}
                    onChange={(event) => update("price", event.target.value)}
                    required
                  />
                  <Field
                    label="Quantity this price buys"
                    name="admin-basis"
                    type="number"
                    min=".001"
                    step="any"
                    value={dialog.quantity}
                    onChange={(event) => update("quantity", event.target.value)}
                    required
                  />
                  <Field label="Unit" id="admin-unit">
                    <select
                      id="admin-unit"
                      value={dialog.unit}
                      onChange={(event) => update("unit", event.target.value)}
                    >
                      {["g", "kg", "ml", "l", "piece"].map((unit) => (
                        <option key={unit}>{unit}</option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label="Valid from"
                    name="valid-from"
                    type="date"
                    value={dialog.validFrom}
                    onChange={(event) =>
                      update("validFrom", event.target.value)
                    }
                    required={dialog.store === "Monoprix"}
                  />
                  <Field
                    label="Valid until"
                    name="valid-until"
                    type="date"
                    value={dialog.validUntil}
                    onChange={(event) =>
                      update("validUntil", event.target.value)
                    }
                    required={dialog.store === "Monoprix"}
                  />
                </div>
              </>
            )}
            {dialog.kind === "recipe" && (
              <Field label="Review status" id="recipe-review-status">
                <select
                  id="recipe-review-status"
                  value={dialog.reviewStatus}
                  onChange={(event) =>
                    update("reviewStatus", event.target.value)
                  }
                >
                  {["draft", "approved", "rejected"].map((status) => (
                    <option key={status}>{status}</option>
                  ))}
                </select>
              </Field>
            )}
            {["product", "recipe"].includes(dialog.kind) && (
              <Field
                label="Review notes and source"
                name="admin-reason"
                value={dialog.reason}
                minLength={5}
                maxLength={600}
                onChange={(event) => update("reason", event.target.value)}
                required
              />
            )}
            {dialog.kind === "report" && (
              <>
                <Field label="Report status" id="report-status">
                  <select
                    id="report-status"
                    value={dialog.status}
                    onChange={(event) => update("status", event.target.value)}
                  >
                    {["open", "resolved", "dismissed"].map((status) => (
                      <option key={status}>{status}</option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Resolution notes"
                  name="resolution-notes"
                  value={dialog.notes}
                  onChange={(event) => update("notes", event.target.value)}
                />
              </>
            )}
            {dialog.kind === "account" && (
              <p>
                {dialog.action === "delete"
                  ? "Delete this account and its private records?"
                  : dialog.action === "active"
                    ? "Restore this account’s ability to sign in?"
                    : "Suspend this account and revoke active sessions?"}
              </p>
            )}
            {dialog.kind === "product/hide" && (
              <p>
                Hide this product from the catalogue and future shopping
                estimates?
              </p>
            )}
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
            <button className="btn-primary" disabled={busy}>
              {busy ? "Saving…" : "Confirm"}
            </button>
          </form>
        )}
      </Dialog>
    </>
  );
}
