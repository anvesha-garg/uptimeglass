import { useEffect } from "react";
import { useParams } from "react-router-dom";

import { ApiError } from "../api/client";
import type { PublicStatus as PublicStatusData } from "../api/statusPages";
import { GlassButton } from "../components/glass/GlassButton";
import { GlassCard } from "../components/glass/GlassCard";
import { Skeleton } from "../components/glass/Skeleton";
import { StatusBadge } from "../components/glass/StatusBadge";
import { StatusBars } from "../components/statusPages/StatusBars";
import { useTheme } from "../hooks/useTheme";
import { usePublicStatus } from "../hooks/useStatusPages";
import { cx } from "../lib/cx";
import { errorMessage } from "../lib/errors";
import { timeAgo } from "../lib/format";
import { OVERALL, incidentDuration, toBadgeStatus } from "../lib/statusPage";

function Services({ data }: { data: PublicStatusData }) {
  if (data.monitors.length === 0) {
    return <p className="page-sub">No services are shown on this page yet.</p>;
  }
  return (
    <ul className="status-services" aria-label="Services">
      {data.monitors.map((monitor) => (
        <li key={monitor.name} className="status-service">
          <div className="status-service__top">
            <h3 className="status-service__name">{monitor.name}</h3>
            <StatusBadge status={toBadgeStatus(monitor.status)} />
          </div>
          <StatusBars
            name={monitor.name}
            days={monitor.days}
            uptime={monitor.uptime_percent}
          />
          <p className="monitor-card__meta">
            {monitor.uptime_percent === null
              ? "No uptime data yet"
              : `${monitor.uptime_percent}% uptime over the last ${monitor.days.length} days`}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Incidents({ data }: { data: PublicStatusData }) {
  if (data.incidents.length === 0) {
    return <p className="page-sub">No incidents in the last 14 days.</p>;
  }
  return (
    <ul className="status-incidents" aria-label="Recent incidents">
      {data.incidents.map((incident) => (
        <li
          key={`${incident.monitor_name}-${incident.started_at}`}
          className="status-incident"
        >
          <div className="status-service__top">
            <h3 className="status-service__name">{incident.monitor_name}</h3>
            <span
              className={cx(
                "badge",
                incident.status === "open" ? "badge--down" : "badge--up",
              )}
            >
              {incident.status === "open" ? "Ongoing" : "Resolved"}
            </span>
          </div>
          <p className="monitor-card__meta">
            Started{" "}
            <time dateTime={incident.started_at}>
              {new Date(incident.started_at).toLocaleString()}
            </time>
            {" · "}
            {incident.status === "open" ? "Down for " : "Lasted "}
            {incidentDuration(incident.started_at, incident.resolved_at)}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** The page anyone can open without logging in. It has no navigation, only the status. */
export function PublicStatus() {
  const { slug = "" } = useParams();
  const { theme, toggle } = useTheme();
  const query = usePublicStatus(slug);
  const data = query.data;
  const next = theme === "dark" ? "light" : "dark";

  const title = data?.title;
  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    document.title = `${title} – Status`;
    return () => {
      document.title = previous;
    };
  }, [title]);

  let content;
  if (query.isPending) {
    content = (
      <GlassCard aria-busy="true">
        <div className="skeleton-stack">
          <Skeleton width="50%" height="1.5rem" />
          <Skeleton />
          <Skeleton width="80%" />
        </div>
      </GlassCard>
    );
  } else if (query.isError) {
    const missing =
      query.error instanceof ApiError && query.error.status === 404;
    content = (
      <GlassCard className="error-card">
        {missing ? (
          <>
            <h1>Status page not found</h1>
            <p>This page does not exist, or it is not public.</p>
          </>
        ) : (
          <>
            <p role="alert">{errorMessage(query.error)}</p>
            <GlassButton variant="secondary" onClick={() => query.refetch()}>
              Try again
            </GlassButton>
          </>
        )}
      </GlassCard>
    );
  } else if (data) {
    const overall = OVERALL[data.overall_status];
    content = (
      <>
        <header>
          <h1>{data.title}</h1>
          {data.description && <p className="page-sub">{data.description}</p>}
        </header>

        <GlassCard
          className={cx("status-banner", `status-banner--${overall.tone}`)}
          role="status"
        >
          <span className="status-banner__icon" aria-hidden="true">
            {overall.icon}
          </span>
          <span className="status-banner__text">{overall.label}</span>
        </GlassCard>

        <GlassCard aria-labelledby="services-heading">
          <h2 id="services-heading" className="section-title">
            Services
          </h2>
          <Services data={data} />
        </GlassCard>

        <GlassCard aria-labelledby="incidents-heading">
          <h2 id="incidents-heading" className="section-title">
            Recent incidents
          </h2>
          <Incidents data={data} />
        </GlassCard>

        <footer className="status-page__foot page-sub">
          Updated {timeAgo(data.generated_at)}. This page refreshes by itself.
          Powered by UptimeGlass.
        </footer>
      </>
    );
  }

  return (
    <main className="status-page">
      <div className="status-page__tools">
        <GlassButton variant="secondary" onClick={toggle}>
          Switch to {next} theme
        </GlassButton>
      </div>
      {content}
    </main>
  );
}
