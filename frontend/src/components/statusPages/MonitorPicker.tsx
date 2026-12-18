import type { Monitor } from "../../api/monitors";
import { MAX_MONITORS_PER_PAGE } from "../../lib/statusPage";
import { GlassButton } from "../glass/GlassButton";

export interface Selection {
  monitor_id: string;
  /** What visitors see. Empty means "use the monitor's own name". */
  display_name: string;
}

interface MonitorPickerProps {
  monitors: Monitor[];
  value: Selection[];
  onChange: (next: Selection[]) => void;
}

/** Choose monitors, give them public names and put them in order. Buttons, no drag and drop. */
export function MonitorPicker({
  monitors,
  value,
  onChange,
}: MonitorPickerProps) {
  const byId = new Map(monitors.map((monitor) => [monitor.id, monitor]));
  const chosen = new Set(value.map((item) => item.monitor_id));
  const available = monitors.filter((monitor) => !chosen.has(monitor.id));

  function move(index: number, by: -1 | 1) {
    const next = [...value];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    onChange(next);
  }

  return (
    <fieldset className="picker">
      <legend className="field__label">Monitors on this page</legend>

      {value.length === 0 ? (
        <p className="page-sub">No monitors added yet.</p>
      ) : (
        <ol className="picker__list" aria-label="Monitors on this page">
          {value.map((item, index) => {
            const name = byId.get(item.monitor_id)?.name ?? "Unknown monitor";
            return (
              <li key={item.monitor_id} className="picker__row">
                <span className="picker__name">{name}</span>
                <input
                  className="field__input"
                  aria-label={`Public name for ${name}`}
                  placeholder={name}
                  maxLength={100}
                  value={item.display_name}
                  onChange={(event) =>
                    onChange(
                      value.map((other, i) =>
                        i === index
                          ? { ...other, display_name: event.target.value }
                          : other,
                      ),
                    )
                  }
                />
                <div className="picker__buttons">
                  <GlassButton
                    variant="secondary"
                    aria-label={`Move ${name} up`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    ↑
                  </GlassButton>
                  <GlassButton
                    variant="secondary"
                    aria-label={`Move ${name} down`}
                    disabled={index === value.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </GlassButton>
                  <GlassButton
                    variant="secondary"
                    aria-label={`Remove ${name}`}
                    onClick={() =>
                      onChange(value.filter((_, i) => i !== index))
                    }
                  >
                    Remove
                  </GlassButton>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {monitors.length === 0 && (
        <p className="page-sub">
          You have no monitors yet. Create one first, then add it here.
        </p>
      )}
      {available.length > 0 && value.length < MAX_MONITORS_PER_PAGE && (
        <div className="picker__add">
          <p className="field__hint">Add a monitor</p>
          <ul className="picker__available">
            {available.map((monitor) => (
              <li key={monitor.id}>
                <GlassButton
                  variant="secondary"
                  aria-label={`Add ${monitor.name}`}
                  onClick={() =>
                    onChange([
                      ...value,
                      { monitor_id: monitor.id, display_name: "" },
                    ])
                  }
                >
                  + {monitor.name}
                </GlassButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  );
}
