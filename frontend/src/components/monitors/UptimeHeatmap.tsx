import type { TimeseriesPoint } from "../../api/monitorDetail";
import { formatPercent } from "../../lib/detailFormat";
import { buildHeatmapDays } from "../../lib/heatmap";

const LEGEND = [
  { level: "none", text: "No data" },
  { level: "ok", text: "99.9% or more" },
  { level: "minor", text: "99% or more" },
  { level: "warn", text: "95% or more" },
  { level: "bad", text: "Below 95%" },
] as const;

export function UptimeHeatmap({ points }: { points: TimeseriesPoint[] }) {
  const days = buildHeatmapDays(points);

  return (
    <div>
      <ul className="heatmap" aria-label="Uptime by day, last 90 days">
        {days.map((day) => {
          const text =
            day.uptime === null
              ? `${day.date}: no data`
              : `${day.date}: ${formatPercent(day.uptime)} uptime, ${day.checks} checks`;
          return <li key={day.date} className={`heat heat--${day.level}`} title={text} aria-label={text} />;
        })}
      </ul>
      <ul className="heat-legend" aria-label="Legend">
        {LEGEND.map((item) => (
          <li key={item.level}>
            <span className={`heat heat--${item.level}`} aria-hidden="true" />
            {item.text}
          </li>
        ))}
      </ul>
      <p className="page-sub">Days are in UTC. Oldest on the left, today on the right.</p>
    </div>
  );
}
