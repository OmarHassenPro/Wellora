import { useEffect, useState } from "react";
import { achievements, treeStages } from "../../data/achievements";
import { badgeCheeks } from "../../data/badgeCheeks";
import { useApp } from "../../context/AppContext";
import { niceDate } from "../../lib/core";
import { Dialog, Icon } from "../shared/UI";
import "./progress-collection.css";

// Index badge definitions once for lookups across the collection.
const byId = new Map(achievements.map((entry) => [entry.id, entry]));
const categories = [
  "All categories",
  ...new Set(achievements.map(({ category }) => category)),
];

function BadgeArt({ badge, earned = true }) {
  // Badge artwork uses different cheek positions.
  const cheeks = badgeCheeks[badge.id];
  return (
    <span
      className={`badge-art ${earned ? "" : "badge-locked"}`}
      aria-hidden="true"
    >
      <img
        src={`/badges/${badge.id}.webp`}
        loading="lazy"
        decoding="async"
        alt=""
      />
      {cheeks &&
        [0, 2].map((offset, index) => (
          <span
            // Use a separate key for each cheek overlay.
            key={offset}
            className="badge-cheek"
            style={{
              left: `${cheeks[offset] / 1.5}%`,
              top: `${cheeks[offset + 1] / 1.5}%`,
              "--cheek-scale": cheeks[4] / 150,
            }}
          >
            {index + 6}
          </span>
        ))}
    </span>
  );
}

// The tree stage represents accumulated achievements across categories.
function TreeArt({ stage }) {
  // Early growth stages deliberately share a leaf count.
  const leaves = [0, 0, 2, 3, 4, 5, 6, 7, 8, 9][stage];
  return (
    <div
      className={`tree-art tree-stage-${stage}`}
      style={{ "--growth": stage, "--leaf-spread": 0.5 + stage / 18 }}
      aria-hidden="true"
    >
      <span className="tree-sun" />
      <span className="tree-cloud tree-cloud-near" />
      <span className="tree-cloud tree-cloud-far" />
      <span className="tree-hill tree-hill-back" />
      <span className="tree-hill tree-hill-front" />
      <span className="tree-ground" />
      <span className="tree-shadow" />
      <div className="tree-plant">
        {stage < 2 && <span className="tree-seed" />}
        {stage > 0 && <span className="tree-trunk" />}
        {stage >= 3 && (
          <>
            <span className="tree-branch tree-branch-left" />
            <span className="tree-branch tree-branch-right" />
          </>
        )}
        {Array.from({ length: leaves }, (_, index) => (
          <span
            key={index}
            className={`tree-leaf tree-leaf-${index + 1}`}
            style={{ "--leaf-delay": `${360 + index * 78}ms` }}
          />
        ))}
        {stage >= 6 && <span className="tree-blossom tree-blossom-left" />}
        {stage >= 7 && <span className="tree-blossom tree-blossom-right" />}
        {stage >= 8 && <span className="tree-fruit tree-fruit-left" />}
        {stage === 9 && <span className="tree-fruit tree-fruit-right" />}
      </div>
      {stage >= 5 && <span className="tree-glint tree-glint-left">✦</span>}
      {stage >= 7 && <span className="tree-glint tree-glint-right">✧</span>}
    </div>
  );
}

// Share one celebration view across growth and badge events.
export function ProgressCelebration({
  achievement,
  stage,
  remaining,
  onNext,
  onClose,
}) {
  const badge = byId.get(achievement);
  const [ready, setReady] = useState(false);

  // Let a checkout or save dialog finish before taking keyboard focus.
  useEffect(() => {
    const openWhenClear = () => {
      // Wait for other dialogs to clear before showing an award.
      if (document.querySelector('[role="dialog"]')) return;
      // Stop observing before mounting the award dialog itself.
      observer.disconnect();
      setReady(true);
    };
    // Watch for the existing dialog to close before showing a celebration.
    const observer = new MutationObserver(openWhenClear);
    observer.observe(document.body, { childList: true, subtree: true });
    // Check immediately in case the page is already clear.
    openWhenClear();
    // A page change must not leave a listener observing the entire document.
    return () => observer.disconnect();
  }, []);

  // The same dialog also announces tree growth without a badge.
  const title = badge ? "Badge unlocked" : "Your Wellora Tree grew";
  return (
    <Dialog
      show={ready}
      title={title}
      onHide={onClose}
      className="unlock-dialog"
    >
      <div
        key={achievement ?? stage}
        className="unlock-body"
        style={{ "--award-hue": badge?.hue ?? 125 }}
      >
        <div className="unlock-stage">
          <div className="unlock-orbit" aria-hidden="true">
            {Array.from({ length: 16 }, (_, i) => (
              <i
                key={i}
                style={{
                  "--angle": i * 22.5 + "deg",
                  "--delay": (i % 3) * 45 + "ms",
                }}
              />
            ))}
          </div>
          {badge ? <BadgeArt badge={badge} /> : <TreeArt stage={stage} />}
        </div>
        <div aria-live="polite" aria-atomic="true">
          <small className="unlock-category">
            {badge
              ? badge.category + " · " + badge.rarity
              : "Stage " + (stage + 1) + " of 10"}
          </small>
          <h3>{badge?.name ?? treeStages[stage]?.[0]}</h3>
          <p>
            {badge?.condition ??
              "Your progress helped your tree reach a new stage."}
          </p>
        </div>
      </div>
      <button
        type="button"
        className="btn-primary unlock-continue"
        // Advance to the next pending celebration.
        onClick={onNext}
      >
        {remaining > 1 ? "Next unlock" : "Done"}{" "}
        <Icon name={remaining > 1 ? "arrow" : "check"} size={16} />
      </button>
    </Dialog>
  );
}

export default function ProgressCollection({ progression }) {
  const { user, mutate, notify } = useApp();
  const [replay, setReplay] = useState(0);
  const [stagePreview, setStagePreview] = useState(null);
  const [browse, setBrowse] = useState(false);
  const [category, setCategory] = useState(categories[0]);
  // Combine lock status with the category selection.
  const [status, setStatus] = useState("all");
  // Replaying an animation must not grant another award.
  const [replayBadge, setReplayBadge] = useState(null);
  const [selected, setSelected] = useState(null);
  // Keep the proposed display selection separate until the save succeeds.
  const [displayDraft, setDisplayDraft] = useState(null);
  const [savingDisplay, setSavingDisplay] = useState(false);
  const [displayError, setDisplayError] = useState("");
  const {
    stage = 0,
    points = 0,
    next = 1,
    awards = [],
    metrics = {},
  } = progression ?? {};
  // Index award dates so tiles can distinguish locked and earned states.
  const dates = new Map(awards.map(({ id, date }) => [id, date]));
  // Reverse first so later awards win same-day ties.
  const earned = [...awards]
    .reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(({ id }) => byId.get(id))
    .filter(Boolean);
  // Ignore pins for missing or unearned badges.
  const pinned = (user.displayedBadges ?? []).filter(
    (id) => dates.has(id) && byId.has(id),
  );
  // Without pins, show the three most recent earned badges.
  const displayed = pinned.length
    ? pinned.map((id) => byId.get(id))
    : earned.slice(0, 3);
  // Filter the collection independently of pinned badges.
  const visible = achievements.filter(
    (badge) =>
      (category === categories[0] || badge.category === category) &&
      // Match the earned filter against the award date index.
      (status === "all" || dates.has(badge.id) === (status === "earned")),
  );
  // Measure progress from the start of this tree stage.
  const firstPoint = treeStages[stage][1];
  const percent =
    // The final tree stage has no next threshold.
    next == null
      ? 100
      : Math.round((100 * (points - firstPoint)) / (next - firstPoint));
  // Use the same tile for earned and locked achievements.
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

  // Persist the display choices without changing which badges were earned.
  async function saveDisplay(badges) {
    // Prevent simultaneous changes to the public selection.
    setSavingDisplay(true);
    setDisplayError("");
    try {
      await mutate("/records/displayed-badges", { badges });
      // Keep draft pins available if the save fails.
      setDisplayDraft(null);
      notify(
        badges ? "Badge display saved." : "Showing your latest earned badges.",
      );
    } catch (error) {
      setDisplayError(error.message);
    } finally {
      setSavingDisplay(false);
    }
  }

  return (
    <>
      <section className="panel tree-panel">
        <div className="tree-frame">
          <TreeArt key={`${stage}:${replay}`} stage={stage} />
          <span className="tree-stage-label">
            Stage {stage + 1} of {treeStages.length}
          </span>
        </div>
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
            // Describe the progress value independently of the tree artwork.
            aria-label="Growth toward the next tree stage"
            value={percent}
            max="100"
          />
          <p className="form-hint">
            {next == null
              ? "Your tree is fully grown."
              : `${next - points} more habit badges to reach ${treeStages[stage + 1][0].toLowerCase()}.`}
          </p>
          <div className="tree-actions">
            <button
              type="button"
              className="btn-soft"
              onClick={() => setStagePreview(stage)}
            >
              Explore growth stages <Icon name="arrow" size={16} />
            </button>
            <button
              type="button"
              className="text-button tree-replay"
              onClick={() => setReplay(replay + 1)}
            >
              Replay growth
            </button>
          </div>
        </div>
      </section>
      {stagePreview !== null && (
        <Dialog
          show
          title="Wellora Tree growth stages"
          onHide={() => setStagePreview(null)}
        >
          <div className="tree-preview">
            <TreeArt key={stagePreview} stage={stagePreview} />
            <div aria-live="polite" aria-atomic="true">
              <h3>{treeStages[stagePreview][0]}</h3>
              <p>
                Stage {stagePreview + 1} of {treeStages.length} ·{" "}
                {stagePreview === stage
                  ? "Your current stage"
                  : `${treeStages[stagePreview][1]} habit badges`}
              </p>
            </div>
            <div className="tree-preview-navigation">
              <button
                type="button"
                className="btn-soft"
                disabled={stagePreview === 0}
                // Browse an earlier stage without changing earned points.
                onClick={() => setStagePreview(stagePreview - 1)}
              >
                Previous stage
              </button>
              <button
                type="button"
                className="btn-soft"
                // Stop previews at the last defined stage.
                disabled={stagePreview === treeStages.length - 1}
                onClick={() => setStagePreview(stagePreview + 1)}
              >
                Next stage
              </button>
            </div>
          </div>
        </Dialog>
      )}
      <section className="panel badge-collection">
        <div className="panel-heading">
          <div>
            <h2>Achievements</h2>
            <p>
              {awards.length} of {achievements.length} collected
            </p>
          </div>
          <div className="action-row badge-shelf-actions">
            {earned.length > 0 && (
              <button
                type="button"
                className="btn-soft"
                onClick={() => {
                  setDisplayError("");
                  setDisplayDraft(displayed.map(({ id }) => id));
                }}
              >
                Customize display
              </button>
            )}
            <button
              className="btn-soft"
              type="button"
              // Open the full collection without replacing display preferences.
              onClick={() => setBrowse(true)}
            >
              Browse badges <Icon name="arrow" size={16} />
            </button>
          </div>
        </div>
        {displayed.length ? (
          <>
            <p className="form-hint badge-shelf-label">
              {pinned.length ? "Your selected badges" : "Latest earned badges"}
            </p>
            <div className="progress-badge-grid">
              {displayed.map(badgeTile)}
            </div>
          </>
        ) : (
          <p className="form-hint">
            Log your first meal or save a meal plan to start your collection.
          </p>
        )}
      </section>
      {displayDraft && (
        <Dialog
          show
          scrollable
          title="Customize badge display"
          onHide={() => !savingDisplay && setDisplayDraft(null)}
        >
          <p>Choose up to three earned badges for your Progress page.</p>
          <p role="status" className="form-hint">
            {displayDraft.length} of 3 selected
          </p>
          <div className="badge-display-choices">
            {earned.map((badge) => {
              const checked = displayDraft.includes(badge.id);
              return (
                <label key={badge.id}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={
                      savingDisplay || (!checked && displayDraft.length >= 3)
                    }
                    onChange={() =>
                      // Edit the selection locally before saving it.
                      setDisplayDraft(
                        checked
                          ? displayDraft.filter((id) => id !== badge.id)
                          : [...displayDraft, badge.id],
                      )
                    }
                  />
                  <BadgeArt badge={badge} />
                  {badge.name}
                </label>
              );
            })}
          </div>
          {displayError && (
            <p role="alert" className="field-error">
              {displayError}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="btn-soft"
              disabled={savingDisplay}
              // A null selection restores automatic recent awards.
              onClick={() => saveDisplay(null)}
            >
              Show latest earned
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={savingDisplay || !displayDraft.length}
              onClick={() => saveDisplay(displayDraft)}
            >
              Save display
            </button>
          </div>
        </Dialog>
      )}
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
                // Filter ownership separately from achievement category.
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
      {replayBadge && (
        <ProgressCelebration
          achievement={replayBadge}
          remaining={1}
          onNext={() => setReplayBadge(null)}
          onClose={() => setReplayBadge(null)}
        />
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
              <>
                <strong>Earned {niceDate(dates.get(selected.id))}</strong>
                <button
                  className="btn-soft"
                  onClick={() => {
                    // Replay the selected award without writing a new achievement.
                    setReplayBadge(selected.id);
                    // Close the details panel before replaying the animation.
                    setSelected(null);
                  }}
                >
                  <Icon name="spark" size={16} /> Replay unlock
                </button>
              </>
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
