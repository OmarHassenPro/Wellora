import { useEffect, useRef, useState } from "react";
import { useApp } from "../../context/AppContext";
import { Icon } from "./UI";

const options = [
  ["system", "monitor", "System"],
  ["light", "sun", "Light"],
  ["dark", "moon", "Dark"],
];

// The same theme choices appear in Settings and the compact header control.
export default function ThemeControl({ inline = false }) {
  // Store the chosen appearance in shared context so both controls reflect the same selection.
  const { theme, setTheme } = useApp();
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  // Keep a reference to the opener for keyboard navigation.
  const trigger = useRef(null);
  useEffect(() => {
    // Closed menus need no document listeners.
    if (!open) return;
    const close = (event) => {
      // Leave clicks inside the picker to its option buttons.
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        // Return keyboard focus to the button that opened the menu.
        trigger.current?.focus();
      }
    };
    // Handle mouse and touch dismissal with the same event.
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    // Remove both listeners before the next opening.
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);
  // Inline settings display the choices without a dropdown.
  if (inline)
    return (
      <div
        className="theme-options"
        role="group"
        aria-label="Choose appearance"
      >
        {options.map(([value, icon, label]) => (
          <button
            type="button"
            key={value}
            aria-pressed={theme === value}
            onClick={() => setTheme(value)}
          >
            <Icon name={icon} size={17} />
            {label}
            {theme === value && <Icon name="check" size={14} />}
          </button>
        ))}
      </div>
    );
  return (
    <div
      className="appearance-control"
      ref={root}
      onBlur={(e) => {
        // Moving between menu options keeps focus inside the control.
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="appearance-trigger"
        aria-label={`Appearance, currently ${theme}`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className="appearance-sun">
          <Icon name="sun" size={19} />
        </span>
        <span className="appearance-moon">
          <Icon name="moon" size={18} />
        </span>
      </button>
      {open && (
        <div className="appearance-menu" role="group" aria-label="Appearance">
          {options.map(([value, icon, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={theme === value}
              onClick={() => {
                setTheme(value);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <Icon name={icon} size={16} />
              {label}
              {theme === value && <Icon name="check" size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
