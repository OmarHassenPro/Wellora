import { useState } from "react";
import { achievements, treeStages } from "../data/achievements";
import { niceDate } from "../lib/core";
import { Dialog, Icon, Panda } from "./UI";
import "./progress-collection.css";

const byId = new Map(achievements.map((entry) => [entry.id, entry]));
const categories = [
  "All categories",
  ...new Set(achievements.map(({ category }) => category)),
];

function BadgeArt({ badge, earned = true }) {
  return (
    <span
      className={`badge-art badge-motif-${badge.motif} ${earned ? "" : "badge-locked"}`}
      style={{ "--badge-hue": badge.hue }}
      aria-hidden="true"
    >
      <i />
      <i />
      <i />
      {badge.id === "going-premium" ? (
        <img src="/brand/panda-going-premium.webp" loading="lazy" alt="" />
      ) : badge.motif === 9 ? (
        <Panda expression="happy" size={40} />
      ) : (
        <b>{badge.symbol}</b>
      )}
    </span>
  );
}

function TreeArt({ stage }) {
  const leaves = [0, 0, 2, 3, 4, 5, 6, 7, 8, 9][stage];
  return (
    <div
      className={`tree-art tree-stage-${stage}`}
      style={{ "--growth": stage }}
      aria-hidden="true"
    >
      <span className="tree-sun" />
      <span className="tree-ground" />
      {stage < 2 && <span className="tree-seed" />}
      {stage > 0 && <span className="tree-trunk" />}
      {stage >= 3 && (
        <>
          <span className="tree-branch tree-branch-left" />
          <span className="tree-branch tree-branch-right" />
        </>
      )}
      {Array.from({ length: leaves }, (_, index) => (
        <span key={index} className={`tree-leaf tree-leaf-${index + 1}`} />
      ))}
      {stage > 6 && (
        <>
          <span className="tree-glint tree-glint-left">✦</span>
          <span className="tree-glint tree-glint-right">✧</span>
        </>
      )}
    </div>
  );
}

export function ProgressCelebration({ achievement, stage, count, onClose }) {
  const badge = byId.get(achievement);
  if (!badge && stage == null) return null;
  return (
    <aside className="growth-announcement">
      {badge ? (
        <BadgeArt badge={badge} />
      ) : (
        <Panda expression="happy" size={46} />
      )}
      <div role="status">
        <small>
          {stage != null ? "Your Wellora Tree grew!" : "Achievement unlocked"}
        </small>
        <strong>{stage != null ? treeStages[stage][0] : badge.name}</strong>
        {stage != null && badge && (
          <small>
            {count === 1
              ? `Also earned ${badge.name}`
              : `Also earned ${count} badges`}
          </small>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss achievement"
        className="icon-button"
        onClick={onClose}
      >
        <Icon name="close" size={18} />
      </button>
    </aside>
  );
}

export default function ProgressCollection({ progression }) {
  const [browse, setBrowse] = useState(false);
  const [category, setCategory] = useState(categories[0]);
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState(null);
  const {
    stage = 0,
    points = 0,
    next = 1,
    awards = [],
    metrics = {},
  } = progression ?? {};
  const dates = new Map(awards.map(({ id, date }) => [id, date]));
  const recent = [...awards]
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(({ id }) => byId.get(id))
    .filter(Boolean)
    .slice(0, 3);
  const visible = achievements.filter(
    (badge) =>
      (category === categories[0] || badge.category === category) &&
      (status === "all" || dates.has(badge.id) === (status === "earned")),
  );
  const firstPoint = treeStages[stage][1];
  const percent =
    next == null
      ? 100
      : Math.round((100 * (points - firstPoint)) / (next - firstPoint));
  const badgeTile = (badge) => (
    <button
      type="button"
      className="progress-badge-tile"
      key={badge.id}
      onClick={() => setSelected(badge)}
    >
      <BadgeArt badge={badge} earned={dates.has(badge.id)} />
      <span>
        <strong>{badge.name}</strong>
        <small>
          {dates.has(badge.id) ? "Earned" : "Locked"} · {badge.rarity}
        </small>
      </span>
    </button>
  );

  return (
    <>
      <section className="panel tree-panel">
        <TreeArt stage={stage} />
        <div>
          <p className="eyebrow">
            <Icon name="leaf" size={15} /> YOUR WELLORA TREE
          </p>
          <h2>{treeStages[stage][0]}</h2>
          <p>
            Everyday habits help your tree grow. Plan meals, cook, keep track of
            your pantry, move in your own way or record a check-in.
          </p>
          <progress
            aria-label="Growth toward the next tree stage"
            value={percent}
            max="100"
          />
          <p className="form-hint">
            {next == null
              ? "Your tree is fully grown."
              : `${next - points} more habit badges to reach ${treeStages[stage + 1][0].toLowerCase()}.`}
          </p>
        </div>
      </section>
      <section className="panel badge-collection">
        <div className="panel-heading">
          <div>
            <h2>Achievements</h2>
            <p>
              {awards.length} of {achievements.length} collected
            </p>
          </div>
          <button
            className="btn-soft"
            type="button"
            onClick={() => setBrowse(true)}
          >
            Browse badges <Icon name="arrow" size={16} />
          </button>
        </div>
        {recent.length ? (
          <div className="progress-badge-grid">{recent.map(badgeTile)}</div>
        ) : (
          <p className="form-hint">
            Log your first meal or save a meal plan to start your collection.
          </p>
        )}
      </section>
      {browse && !selected && (
        <Dialog
          show
          title="Achievement collection"
          onHide={() => setBrowse(false)}
          wide
          scrollable
        >
          <div className="badge-filters">
            <label>
              Category{" "}
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                {categories.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Status{" "}
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="all">All badges</option>
                <option value="earned">Earned</option>
                <option value="locked">Locked</option>
              </select>
            </label>
          </div>
          {visible.length ? (
            <div className="progress-badge-grid">{visible.map(badgeTile)}</div>
          ) : (
            <p>No badges match these filters.</p>
          )}
        </Dialog>
      )}
      {selected && (
        <Dialog show title={selected.name} onHide={() => setSelected(null)}>
          <div className="progress-celebration">
            <BadgeArt badge={selected} earned={dates.has(selected.id)} />
            <p>
              {selected.category} · {selected.rarity}
            </p>
            <p>{selected.condition}</p>
            {dates.has(selected.id) ? (
              <strong>Earned {niceDate(dates.get(selected.id))}</strong>
            ) : (
              <>
                <progress
                  value={Math.min(
                    selected.target,
                    metrics[selected.metric] ?? 0,
                  )}
                  max={selected.target}
                  aria-label="Progress toward this achievement"
                />
                <p>
                  {Math.min(selected.target, metrics[selected.metric] ?? 0)} of{" "}
                  {selected.target}
                </p>
              </>
            )}
            <button
              className="btn-soft"
              type="button"
              onClick={() => setSelected(null)}
            >
              {browse ? "Back to collection" : "Close"}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
