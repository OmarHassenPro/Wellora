import { Icon } from "../shared/UI";
import { niceDate } from "../../lib/core";

// Share a single formatter across counts and chart labels.
const number = new Intl.NumberFormat("en-GB");

// Reuse the same bar scale for each group of counts.
function Breakdown({ title, items }) {
  // Keep bar widths valid when every count is zero.
  const largest = Math.max(1, ...items.map((item) => item.total));
  return (
    <section className="panel admin-stat-panel">
      <h2>{title}</h2>
      {items.length ? (
        <ul className="admin-breakdown">
          {items.map(({ label, total }) => (
            <li key={label}>
              <span>{label}</span>
              <strong>{number.format(total)}</strong>
              {/* The printed count already gives the accessible value. */}
              <div className="admin-stat-track" aria-hidden="true">
                <div style={{ width: `${(100 * total) / largest}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No records yet.</p>
      )}
    </section>
  );
}

export default function AdminOverview({ counts, statistics }) {
  // Keep time-series signups separate from store-level statistics.
  const { signups, stores } = statistics;
  // Scale daily signups against the busiest day in this window.
  const max = Math.max(1, ...signups.map((row) => row.total));
  // Count only signups in the chart's time window.
  const newMembers = signups.reduce((sum, row) => sum + row.total, 0);
  return (
    <div className="admin-statistics">
      <div className="admin-overview">
        {[
          ["Member accounts", counts.members, "users"],
          ["Active accounts", counts.activeMembers, "check"],
          ["Recipe records", counts.recipes, "book"],
          ["Products", counts.products, "bag"],
        ].map(([label, count, icon]) => (
          <section className="panel admin-stat-tile" key={label}>
            <div>
              <Icon name={icon} size={18} />
              <span>{label}</span>
            </div>
            <strong>{number.format(count)}</strong>
          </section>
        ))}
      </div>
      <section className="panel admin-stat-panel admin-signups">
        <header>
          <div>
            <h2>New accounts</h2>
            <p>Last 14 days · Tunis time</p>
          </div>
          <strong>{number.format(newMembers)}</strong>
        </header>
        <ol aria-label="Daily new accounts" className="admin-signup-chart">
          {signups.map(({ date, total }, index) => (
            <li
              key={date}
              // Announce the full date even where the axis omits it.
              aria-label={`${niceDate(date)} · ${total} new accounts`}
              title={`${niceDate(date)} · ${total} new accounts`}
            >
              <div aria-hidden="true" className="admin-signup-track">
                <span style={{ height: `${(total / max) * 100}%` }} />
              </div>
              <small aria-hidden="true">
                {/* Label every third day and always include the last day. */}
                {index % 3 === 0 || index === signups.length - 1
                  ? niceDate(date).split(" ")[0]
                  : ""}
              </small>
            </li>
          ))}
        </ol>
      </section>
      <div className="admin-stat-columns">
        <Breakdown title="Products by store" items={stores} />
        <Breakdown
          title="Wellness journal records"
          items={[
            { label: "Meals logged", total: counts.meals },
            { label: "Progress check-ins", total: counts.checkins },
            { label: "Activities logged", total: counts.activities },
          ]}
        />
      </div>
    </div>
  );
}
