import { appliances } from "../../data/kitchen";
import { Icon } from "../shared/UI";
import "./kitchen.css";

// The parent owns equipment choices so the same picker works in setup and profile edits.
export default function KitchenPicker({ value, onChange }) {
  // A missing answer differs from choosing no appliances.
  const picked = value || [];
  // Pins and checkboxes share the same appliance IDs.
  function toggle(id) {
    onChange(
      picked.includes(id)
        ? picked.filter((item) => item !== id)
        : [...picked, id],
    );
  }
  return (
    <fieldset className="kitchen-picker">
      <legend>Your kitchen</legend>
      <p className="form-hint">
        Select the appliances you can cook with. The planner will use recipes
        that fit.
      </p>
      <div className="kitchen-scene">
        <img
          src="/editorial/kitchen-studio.webp"
          width="1200"
          height="800"
          alt="A kitchen with appliances on a shelf, a counter and a built-in oven."
        />
        {appliances.map(({ id, name, x, y }) => (
          <button
            type="button"
            key={id}
            className="kitchen-pin"
            style={{ left: x + "%", top: y + "%" }}
            aria-label={name}
            aria-pressed={picked.includes(id)}
            onClick={() => toggle(id)}
          >
            <Icon name={picked.includes(id) ? "check" : "plus"} size={16} />
            <span aria-hidden="true">{name}</span>
          </button>
        ))}
      </div>
      <div className="appliance-list" aria-label="Kitchen equipment">
        {appliances.map(({ id, name }) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={picked.includes(id)}
              onChange={() => toggle(id)}
            />
            {name}
          </label>
        ))}
      </div>
      {value == null ? (
        <button
          type="button"
          className="text-button"
          onClick={() => onChange([])}
        >
          I have no cooking appliances
        </button>
      ) : (
        <small className="form-hint" aria-live="polite">
          {picked.length
            ? `${picked.length} selected`
            : "No appliances selected · show no-cook meals"}
        </small>
      )}
    </fieldset>
  );
}
