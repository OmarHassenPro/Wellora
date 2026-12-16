import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "react-bootstrap";
import { photoUrl } from "../../lib/photos";
import { niceDate, round } from "../../lib/core";
// Share the SVG drawing definitions while allowing callers to size each icon.
export function Icon({ name, size = 20, ...props }) {
  // Reuse SVG paths without loading separate icon files.
  const paths = {
    lock: "M6 10h12v11H6ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
    leaf: "M20 4c-10-1-16 3-15 10 1 5 8 7 12 2 3-4 3-8 3-12ZM5 20 16 9",
    home: "m3 10 9-7 9 7v10H3ZM9 20v-7h6v7",
    calendar: "M5 5h14v16H5ZM8 2v6M16 2v6M5 10h14",
    book: "M12 5c-3-2-7-2-10-1v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-3-1-7-1-10 1Zm0 0v15",
    camera:
      "M3 7h4l2-3h6l2 3h4v13H3ZM15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z",
    text: "M4 5h16M4 10h16M4 15h12M4 20h8",
    bag: "M5 7h14l2 14H3ZM8 7V5a4 4 0 0 1 8 0v2",
    food: "M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 3c-4 2-4 8 0 9v9M19 3v9",
    activity: "M2 12h5l3-8 4 16 3-8h5",
    chart: "M4 3v17h17M7 14l4-4 4 2 5-7",
    sun: "M12 3V1M12 23v-2M3 12H1M23 12h-2M5 5 3 3M21 21l-2-2M5 19l-2 2M21 3l-2 2M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
    moon: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11",
    bell: "M5 17h14l-2-3V9a5 5 0 0 0-10 0v5ZM10 21h4",
    plus: "M12 5v14M5 12h14",
    arrow: "M4 12h16M14 6l6 6-6 6",
    chevrons: "m5 6 6 6-6 6m7-12 6 6-6 6",
    chevron: "m9 5 7 7-7 7",
    check: "m4 12 5 5L20 6",
    close: "m6 6 12 12M6 18 18 6",
    search: "M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
    settings:
      "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M10 2h4l1 3 3 1 3 1v4l-3 2-1 3-2 3h-4l-2-3-3-1-3-2V9l3-2 1-3Z",
    logout: "M9 3H3v18h6M10 12h12M17 7l5 5-5 5",
    menu: "M4 6h16M4 12h16M4 18h16",
    download: "M12 3v12M7 10l5 5 5-5M4 16v5h16v-5",
    edit: "m4 16 12-12 4 4L8 20H4ZM13 7l4 4",
    trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7",
    heart: "M12 21 3 12C-2 5 7-1 12 6c5-7 14-1 9 6Z",
    clock: "M12 6v6l4 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
    shield: "M12 2 3 6v6c0 6 9 10 9 10s9-4 9-10V6ZM8 12l3 3 5-6",
    info: "M12 11v6M12 7v1M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0",
    fire: "M13 2c2 7-5 8-2 12 2-1 4-3 5-5 6 6 4 13-4 13S1 13 7 7c0 5 3 5 3 1Z",
    spark: "m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z",
    wallet: "M3 6h17v15H3ZM3 6V3h14v3M20 11h-6v5h6",
    scale: "M4 5h16v16H4ZM8 10a5 5 0 0 1 8 0M12 10l2-3",
    steps:
      "M8 2c-2 0-4 6-3 9h5c1-4 1-9-2-9ZM5 14v3a2.5 2.5 0 0 0 5 0v-3ZM17 8c-2 0-4 6-3 9h5c1-4 1-9-2-9ZM14 20v2h5v-2",
    explore: "M8 5l11 7-11 7Z",
    diagonal: "M5 19 19 5M6 5h13v13",
    monitor: "M3 4h18v13H3ZM8 21h8M12 17v4",
    pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0",
    users:
      "M16 21v-4c0-5-12-5-12 0v4M10 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M17 4c4 0 4 7 0 7M18 14c3 0 4 2 4 6",
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      // Let surrounding controls supply accessible names for decorative icons.
      aria-hidden="true"
      {...props}
    >
      <path d={paths[name] || paths.leaf} />
    </svg>
  );
}
export function PremiumBadge({
  children = "Premium",
  className = "",
  locked = false,
}) {
  return (
    <span className={`premium-badge ${className}`}>
      <Icon name={locked ? "lock" : "spark"} size={12} />
      {children}
    </span>
  );
}
// Reuse the same wordmark across compact and full layouts.
export function Brand({ large = false }) {
  return (
    <span
      className={`brand-lockup ${large ? "brand-lockup-large" : ""}`}
      role="img"
      aria-label="Wellora"
    >
      <img src="/brand/mark.png" alt="" width="212" height="161" />
      <span className="brand-wordmark" aria-hidden="true" />
    </span>
  );
}
// Keep page actions alongside the heading when a screen supplies them.
export function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow || "YOUR EVERYDAY WELLNESS"}</div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
// Pair empty states with a recovery action when available.
export function Empty({
  emoji = "🌱",
  mascot,
  title = "A fresh start",
  text,
  action,
}) {
  return (
    <div className="empty-state">
      {mascot ? (
        <span className="empty-mascot">
          <Panda expression={mascot} size={68} />
        </span>
      ) : (
        <span className="empty-emoji" aria-hidden="true">
          {emoji}
        </span>
      )}
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}
const pandaArt = {
  happy: "/brand/coach-panda.webp",
  // Select artwork by state independently of animation timing.
  thinking: "/brand/panda-thinking.webp",
  worried: "/brand/panda-worried.webp",
  sad: "/brand/panda-sad.webp",
};
// Centralize expression selection so callers only specify mood.
export function Panda({ expression, size = 40 }) {
  return (
    <img
      className="panda"
      data-expression={expression}
      src={pandaArt[expression]}
      alt=""
      width={size}
      height={size}
    />
  );
}
// Pair a mascot expression with feedback while allowing the caller to set its announcement role.
export function PandaMessage({
  expression,
  children,
  className = "",
  size,
  id,
  role = "status",
}) {
  return (
    <span className={`panda-message ${className}`} role={role} id={id}>
      <Panda expression={expression} size={size} />
      <span>{children}</span>
    </span>
  );
}
// Pair pending operations with a readable status message.
export function WorkingStatus({ children, className = "", mascot = false }) {
  return (
    <span className={`working-status ${className}`} role="status">
      {mascot ? (
        <Panda expression="thinking" />
      ) : (
        <span className="working-indicator" aria-hidden="true" />
      )}
      {children}
    </span>
  );
}
// Associate the visible label and validation feedback with the input.
export function Field({ label, error, hint, children, ...props }) {
  // Use the field name as the default label target.
  const id = props.id || props.name;
  return (
    <div className={`field ${error ? "has-error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children || (
        <input
          id={id}
          aria-invalid={!!error}
          // Reference an error only while its element exists.
          aria-describedby={error ? `${id}-error` : undefined}
          {...props}
        />
      )}{" "}
      {hint && <small>{hint}</small>}
      {error && (
        <small id={`${id}-error`} className="field-error">
          {error}
        </small>
      )}
    </div>
  );
}
export function Dialog({
  show,
  onHide,
  title,
  children,
  wide = false,
  scrollable = false,
  className = "",
  tapToDismiss = false,
  descriptionId,
  headerAction,
  onExited,
}) {
  // Each dialog needs a unique accessible title reference.
  const titleId = useId();
  // Tap-to-close behavior is opt-in for informational dialogs.
  const dismissContent = tapToDismiss
    ? (event) => {
        // Let buttons handle their own clicks in dismissible dialogs.
        if (!event.target.closest("button")) onHide();
      }
    : undefined;
  return (
    <Modal
      show={show}
      onHide={onHide}
      onExited={onExited}
      centered
      scrollable={scrollable}
      size={wide ? "lg" : undefined}
      className={`wellora-modal ${className}`}
      aria-labelledby={titleId}
      // Connect optional dialog instructions to the overlay.
      aria-describedby={descriptionId}
    >
      <Modal.Header closeButton={!headerAction} onClick={dismissContent}>
        <Modal.Title as="h2" id={titleId}>
          {title}
        </Modal.Title>
        {headerAction}
      </Modal.Header>
      <Modal.Body onClick={dismissContent}>{children}</Modal.Body>
    </Modal>
  );
}
// Keep confirmation behavior consistent across destructive actions.
export function Confirm({
  show,
  onHide,
  onConfirm,
  title = "Are you sure?",
  text,
  button = "Confirm",
}) {
  return (
    <Dialog show={show} onHide={onHide} title={title}>
      <p>{text}</p>
      <div className="dialog-actions">
        <button className="btn-soft" onClick={onHide}>
          Cancel
        </button>
        <button
          className="btn-danger-soft"
          onClick={() => {
            onConfirm();
            onHide();
          }}
        >
          {button}
        </button>
      </div>
    </Dialog>
  );
}
export function Pill({ children, tone = "green" }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}
// Share progress semantics across different units.
export function ProgressLine({ value, max, color = "var(--green)" }) {
  return (
    <div
      className="progress-track"
      role="progressbar"
      aria-valuenow={round(value)}
      aria-valuemin="0"
      // Keep the accessible range valid when progress exceeds target.
      aria-valuemax={Math.max(max, value)}
    >
      <span
        style={{
          // A missing maximum should render an empty progress bar.
          width: `${Math.min(100, max ? (value / max) * 100 : 0)}%`,
          background: color,
        }}
      />
    </div>
  );
}
export function NutritionRing({ value, max }) {
  // Cap the ring at one full turn when intake exceeds the goal.
  const ratio = Math.min(1, value / max || 0);
  return (
    <div className="nutrition-ring">
      <svg
        viewBox="0 0 200 200"
        // Provide the numeric total independently of the graphic.
        aria-label={`${round(value)} of ${max} calories consumed`}
        role="img"
      >
        <circle className="ring-bg" cx="100" cy="100" r="84" />
        <circle
          className="ring-value"
          cx="100"
          cy="100"
          r="84"
          strokeDasharray={`${ratio * 528} 528`}
          transform="rotate(-90 100 100)"
        />
      </svg>
      <div>
        <span className="ring-flame">
          <Icon name="fire" size={20} />
        </span>
        <strong>{Math.max(0, max - round(value)).toLocaleString()}</strong>
        <span>kcal remaining</span>
        <small>of {max.toLocaleString()} kcal</small>
      </div>
    </div>
  );
}
// Compact and full charts share the same weight history calculation.
export function WeightChart({ entries, compact = false }) {
  if (!entries.length)
    return (
      <Empty
        emoji="📈"
        title="Your story starts here"
        text="Add a check-in to see your weight trend."
      />
    );
  // Pad the weight range so identical readings still plot.
  const rows = [...entries]
      // Plot weigh-ins in date order regardless of entry order.
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-12),
    weights = rows.map((r) => r.weight),
    // Add vertical padding so equal measurements still span a nonzero range.
    min = Math.min(...weights) - 0.5,
    max = Math.max(...weights) + 0.5,
    w = 600,
    h = compact ? 150 : 230;
  // SVG coordinates increase downward, so heavier readings use smaller y values.
  const points = rows.map((r, i) => [
    45 + (i * (w - 80)) / Math.max(1, rows.length - 1),
    // Subtract from the maximum because SVG coordinates increase downwards.
    20 + ((max - r.weight) / (max - min)) * (h - 50),
  ]);
  return (
    <svg
      className="weight-chart"
      viewBox={`0 0 ${w} ${h + 30}`}
      role="img"
      // Summarize the plotted range for screen readers.
      aria-label={`Weight trend from ${weights[0]} to ${weights.at(-1)} kilograms`}
    >
      <defs>
        <linearGradient
          id={compact ? "chartFillSmall" : "chartFill"}
          x1="0"
          x2="0"
          y1="0"
          y2="1"
        >
          <stop stopColor="#22A652" stopOpacity=".15" />
          <stop offset="1" stopColor="#22A652" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line
            x1="45"
            x2="580"
            y1={20 + t * (h - 50)}
            y2={20 + t * (h - 50)}
            stroke="var(--line)"
            strokeDasharray="4 5"
          />
          <text x="0" y={24 + t * (h - 50)}>
            {round(max - t * (max - min), 1)}
          </text>
        </g>
      ))}
      <path
        d={`M${points.map((p) => p.join(",")).join(" L")} L${points.at(-1)[0]},${h - 30} L45,${h - 30} Z`}
        fill={`url(#${compact ? "chartFillSmall" : "chartFill"})`}
      />
      <polyline
        points={points.map((p) => p.join(",")).join(" ")}
        fill="none"
        stroke="var(--green)"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {points.map((p, i) => (
        <g key={i}>
          <circle
            cx={p[0]}
            cy={p[1]}
            r="4"
            fill="var(--surface)"
            stroke="var(--green)"
            strokeWidth="2"
          />
          <title>{`${niceDate(rows[i].date)} · ${rows[i].weight} kg`}</title>
          {(!compact || i === 0 || i === points.length - 1) && (
            <text x={p[0]} y={h + 4} textAnchor="middle">
              {niceDate(rows[i].date)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
// Resolve a stored photo by its application ID.
export function Photo({ id, alt, className, fallback = null, eager = false }) {
  // Remember which photo failed so a replacement ID can be tried.
  const [failedId, setFailedId] = useState(null);
  // A failed photo should not hide a later upload with a different ID.
  if (!id || failedId === id) return fallback;
  return (
    <img
      src={photoUrl(id)}
      alt={alt}
      className={className}
      loading={eager ? "eager" : "lazy"}
      onError={() => setFailedId(id)}
    />
  );
}

export function Intro({ onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    // Skip the intro entirely when reduced motion is enabled.
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    if (preference.matches) {
      onClose();
      return;
    }
    // Capture the mounted dialog for effect cleanup.
    const element = dialog.current;
    element.showModal();
    // Limit intro playback even if no animation event fires.
    const timer = setTimeout(onClose, 3000);
    // Honor motion preferences changed during the intro.
    const motionChanged = (event) => {
      if (event.matches) onClose();
    };
    preference.addEventListener("change", motionChanged);
    return () => {
      clearTimeout(timer);
      element.close();
      preference.removeEventListener("change", motionChanged);
    };
  }, [onClose]);
  return (
    <dialog
      ref={dialog}
      className="brand-reveal"
      aria-label="Welcome to Wellora"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button onClick={onClose} className="intro-dismiss">
        Skip intro <Icon name="arrow" size={16} />
      </button>
      <div className="reveal-center" aria-hidden="true">
        <div className="reveal-orbits">
          <i />
          <i />
          <i />
        </div>
        <div className="reveal-lockup">
          <span className="reveal-mark">
            <img src="/brand/mark.png" alt="" />
          </span>
          <span className="reveal-type">
            <span className="brand-wordmark" />
          </span>
        </div>
        <div className="reveal-line">
          <i />
        </div>
      </div>
    </dialog>
  );
}
