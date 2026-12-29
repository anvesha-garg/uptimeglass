import { useState } from "react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";

import { ApiError } from "../api/client";
import type { Bucket, TimeWindow } from "../api/monitorDetail";
import { AskPanel } from "../components/ai/AskPanel";
import { ExplainPanel } from "../components/ai/ExplainPanel";
import { MonitorAlerts } from "../components/alerts/MonitorAlerts";
import { GlassButton } from "../components/glass/GlassButton";
import { GlassCard } from "../components/glass/GlassCard";
import { InfoTip } from "../components/glass/InfoTip";
import { Skeleton } from "../components/glass/Skeleton";
import { StatusBadge } from "../components/glass/StatusBadge";
import { LatencyChart } from "../components/monitors/LatencyChart";
import { Loadable } from "../components/monitors/Loadable";
import { MonitorIncidents } from "../components/monitors/MonitorIncidents";
import { RecentChecks } from "../components/monitors/RecentChecks";
import { UptimeHeatmap } from "../components/monitors/UptimeHeatmap";
import { useAiEnabled } from "../hooks/useAi";
import {
  useChecks,
  useMonitor,
  useMonitorIncidents,
  useSummary,
  useTimeseries,
} from "../hooks/useMonitorDetail";
import type { TermId } from "../lib/help";
import { formatMs, formatPercent, sslLabel } from "../lib/detailFormat";
import { errorMessage } from "../lib/errors";
import { formatInterval, timeAgo } from "../lib/format";

const RANGES: { value: TimeWindow; label: string }[] = [
  { value: "24h", label: "24 hours" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
];

// Short ranges show hourly points, long ranges daily points.
const BUCKET: Record<TimeWindow, Bucket> = { "24h": "hour", "7d": "hour", "30d": "day", "90d": "day" };

function Stat({
  id,
  label,
  value,
  term,
}: {
  id: string;
  label: string;
  value: ReactNode;
  term?: TermId;
}) {
  return (
    <GlassCard className="stat" data-testid={`stat-${id}`}>
      <div className="stat__label-row">
        <span className="stat__label">{label}</span>
        {term && <InfoTip term={term} />}
      </div>
      <span className="stat__value">{value}</span>
    </GlassCard>
  );
}

export function MonitorDetail() {
  const { id = "" } = useParams();
  const [range, setRange] = useState<TimeWindow>("24h");
  const bucket = BUCKET[range];
  const aiEnabled = useAiEnabled();

  const monitor = useMonitor(id);
  const summary = useSummary(id, range);
  const series = useTimeseries(id, range, bucket);
  const heat = useTimeseries(id, "90d", "day");
  const checks = useChecks(id);
  const incidents = useMonitorIncidents(id);

  if (monitor.isPending) {
    return (
      <GlassCard aria-busy="true">
        <div className="skeleton-stack">
          <Skeleton width="40%" height="1.5rem" />
          <Skeleton width="60%" />
        </div>
      </GlassCard>
    );
  }

  if (monitor.isError) {
    const missing = monitor.error instanceof ApiError && monitor.error.status === 404;
    return (
      <GlassCard className="error-card">
        {missing ? (
          <h1>Monitor not found</h1>
        ) : (
          <p role="alert">{errorMessage(monitor.error)}</p>
        )}
        {!missing && (
          <GlassButton variant="secondary" onClick={() => monitor.refetch()}>
            Try again
          </GlassButton>
        )}
        <Link className="nav-link" to="/monitors">
          Back to monitors
        </Link>
      </GlassCard>
    );
  }

  const m = monitor.data;

  return (
    <>
      <div>
        <Link className="nav-link" to="/monitors">
          ← Monitors
        </Link>
      </div>

      <div className="page-head">
        <div>
          <div className="monitor-card__title">
            <h1>{m.name}</h1>
            <StatusBadge status={m.status} />
            <InfoTip term="status" />
          </div>
          <p className="page-sub detail-url">{m.url}</p>
          <p className="page-sub">
            {m.method} every {formatInterval(m.interval_seconds)} · Checked{" "}
            {timeAgo(m.last_checked_at)} · {sslLabel(m.ssl_expires_at)}
          </p>
        </div>
        <div className="range" role="group" aria-label="Time range">
          {RANGES.map((option) => (
            <GlassButton
              key={option.value}
              variant={option.value === range ? "primary" : "secondary"}
              aria-pressed={option.value === range}
              onClick={() => setRange(option.value)}
            >
              {option.label}
            </GlassButton>
          ))}
        </div>
      </div>

      <Loadable query={summary}>
        {(s) => (
          <section className="stats" aria-label="Summary">
            <Stat id="uptime" label="Uptime" term="uptime" value={formatPercent(s.uptime_percent)} />
            <Stat id="avg" label="Average" term="average" value={formatMs(s.avg_ms)} />
            <Stat id="p95" label="p95" term="p95" value={formatMs(s.p95_ms)} />
            <Stat id="checks" label="Checks" term="checks" value={s.checks} />
          </section>
        )}
      </Loadable>

      <GlassCard aria-labelledby="latency-heading">
        <h2 id="latency-heading" className="section-title">
          Latency
        </h2>
        <Loadable query={series}>
          {(data) => <LatencyChart points={data.points} bucket={bucket} />}
        </Loadable>
        {/* AI explains at most 30 days. key= resets the answer when the range changes. */}
        {aiEnabled && (
          <ExplainPanel
            key={range}
            monitorId={id}
            window={range === "90d" ? "30d" : range}
          />
        )}
      </GlassCard>

      {aiEnabled && (
        <GlassCard aria-labelledby="ask-heading">
          <h2 id="ask-heading" className="section-title">
            Ask about this monitor
          </h2>
          <AskPanel monitorId={id} />
        </GlassCard>
      )}

      <GlassCard aria-labelledby="heatmap-heading">
        <h2 id="heatmap-heading" className="section-title">
          Uptime by day
        </h2>
        <Loadable query={heat}>{(data) => <UptimeHeatmap points={data.points} />}</Loadable>
      </GlassCard>

      <GlassCard aria-labelledby="checks-heading">
        <h2 id="checks-heading" className="section-title">
          Recent checks
        </h2>
        <Loadable query={checks}>{(data) => <RecentChecks checks={data.items} />}</Loadable>
      </GlassCard>

      <GlassCard aria-labelledby="incidents-heading" data-testid="monitor-incidents">
        <h2 id="incidents-heading" className="section-title">
          Incidents
        </h2>
        <Loadable query={incidents}>{(data) => <MonitorIncidents incidents={data.items} />}</Loadable>
      </GlassCard>

      <GlassCard aria-labelledby="alerts-heading">
        <h2 id="alerts-heading" className="section-title">
          Alert channels
        </h2>
        <MonitorAlerts monitorId={id} />
      </GlassCard>
    </>
  );
}
