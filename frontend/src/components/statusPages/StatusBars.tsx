import type { PublicDay } from "../../api/statusPages";
import { heatLevel } from "../../lib/heatmap";

interface StatusBarsProps {
  name: string;
  days: PublicDay[];
  uptime: number | null;
}

/** One thin bar per day, oldest on the left. Same colors and thresholds as the heatmap. */
export function StatusBars({ name, days, uptime }: StatusBarsProps) {
  const summary =
    uptime === null
      ? `${name}: no uptime data yet`
      : `${name}: ${uptime}% uptime over the last ${days.length} days`;

  return (
    <div>
      {/* One label for the whole strip: 90 separate labels would be noise for a screen reader. */}
      <div className="status-bars" role="img" aria-label={summary}>
        {days.map((day) => (
          <span
            key={day.date}
            className={`status-bar heat--${heatLevel(day.uptime_percent)}`}
            title={
              day.uptime_percent === null
                ? `${day.date}: no data`
                : `${day.date}: ${day.uptime_percent}% uptime`
            }
          />
        ))}
      </div>
      <div className="status-bars__axis" aria-hidden="true">
        <span>{days.length} days ago</span>
        <span>Today</span>
      </div>
    </div>
  );
}
