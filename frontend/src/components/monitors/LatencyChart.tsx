import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { Bucket, TimeseriesPoint } from "../../api/monitorDetail";
import { EmptyState } from "../glass/EmptyState";

interface LatencyChartProps {
  points: TimeseriesPoint[];
  bucket: Bucket;
}

function axisLabel(iso: string, bucket: Bucket, showDate: boolean): string {
  const date = new Date(iso);
  if (bucket === "day") return date.toLocaleDateString([], { month: "short", day: "numeric" });
  if (showDate) {
    return date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit" });
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function LatencyChart({ points, bucket }: LatencyChartProps) {
  const showDate = points.length > 26; // more than a day of hourly points
  const data = points.map((point) => ({
    time: point.time,
    label: axisLabel(point.time, bucket, showDate),
    avg: point.avg_ms === null ? null : Math.round(point.avg_ms),
    p95: point.p95_ms === null ? null : Math.round(point.p95_ms),
  }));
  const averages = data.flatMap((row) => (row.avg === null ? [] : [row.avg]));

  if (averages.length === 0) {
    return (
      <EmptyState
        title="No latency data yet"
        description="Latency appears after the first successful checks."
      />
    );
  }

  const description = `Latency chart with ${data.length} points. Average between ${Math.min(
    ...averages,
  )} and ${Math.max(...averages)} milliseconds.`;

  return (
    <div className="chart" role="img" aria-label={description}>
      <ResponsiveContainer width="100%" height={260} initialDimension={{ width: 640, height: 260 }}>
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--glass-border)" strokeDasharray="3 3" />
          <XAxis dataKey="label" stroke="var(--text-muted)" fontSize={12} minTickGap={24} />
          <YAxis stroke="var(--text-muted)" fontSize={12} unit=" ms" width={64} />
          <Tooltip
            contentStyle={{
              background: "var(--glass-fallback)",
              border: "1px solid var(--glass-border)",
              borderRadius: 8,
              color: "var(--text)",
            }}
            labelFormatter={(_label, payload) => {
              const time = payload?.[0]?.payload?.time;
              return typeof time === "string" ? new Date(time).toLocaleString() : "";
            }}
            formatter={(value) => `${Math.round(Number(value))} ms`}
          />
          <Line
            type="monotone"
            dataKey="avg"
            name="Average"
            stroke="var(--accent)"
            strokeWidth={2}
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="p95"
            name="p95"
            stroke="var(--status-degraded)"
            strokeWidth={2}
            strokeDasharray="5 4"
            dot={false}
            connectNulls={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
