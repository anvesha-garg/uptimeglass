import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";

import type { Incident, IncidentPage, IncidentStatusFilter } from "../api/incidents";
import { EmptyState } from "../components/glass/EmptyState";
import { GlassButton } from "../components/glass/GlassButton";
import { GlassCard } from "../components/glass/GlassCard";
import { Loadable } from "../components/monitors/Loadable";
import { useIncidents } from "../hooks/useIncidents";
import { useMonitors } from "../hooks/useMonitors";
import { formatDuration } from "../lib/detailFormat";
import { timeAgo } from "../lib/format";

const PAGE_SIZE = 20;

const STATUS_OPTIONS: { value: IncidentStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
];

// The filters live in the address bar (?status=open&monitor=<id>&page=2),
// so a filtered list can be bookmarked or shared, and Back works.
function parseStatus(raw: string | null): IncidentStatusFilter {
  return raw === "open" || raw === "resolved" ? raw : "all";
}

function parsePage(raw: string | null): number {
  const value = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(value) && value >= 1 ? value : 1;
}

function IncidentRow({ incident, monitorName }: { incident: Incident; monitorName: string }) {
  const open = incident.status === "open";
  return (
    <li className="incident-row">
      <div className="incident-row__head">
        <span className={open ? "result result--bad" : "result result--ok"}>
          {open ? "Open" : "Resolved"}
        </span>
        <Link className="incident-row__monitor" to={`/monitors/${incident.monitor_id}`}>
          {monitorName}
        </Link>
      </div>
      <p className="incident-row__cause">{incident.cause}</p>
      {incident.ai_summary && <p className="page-sub">{incident.ai_summary}</p>}
      <p className="page-sub">
        Started{" "}
        <time dateTime={incident.started_at} title={new Date(incident.started_at).toLocaleString()}>
          {timeAgo(incident.started_at)}
        </time>{" "}
        · {open ? "ongoing for" : "lasted"} {formatDuration(incident.started_at, incident.resolved_at)}
      </p>
    </li>
  );
}

function Pager({
  page,
  total,
  onPage,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const first = (page - 1) * PAGE_SIZE + 1;
  const last = Math.min(total, page * PAGE_SIZE);
  return (
    <nav className="pager" aria-label="Pagination">
      <span className="page-sub">
        Showing {first}–{last} of {total}
      </span>
      <div className="pager__buttons">
        <GlassButton variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </GlassButton>
        <GlassButton variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </GlassButton>
      </div>
    </nav>
  );
}

export function Incidents() {
  const [params, setParams] = useSearchParams();
  const status = parseStatus(params.get("status"));
  const monitorId = params.get("monitor") ?? "";
  const page = parsePage(params.get("page"));
  const filtered = status !== "all" || monitorId !== "";

  const query = useIncidents({
    status,
    monitorId,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const monitors = useMonitors();

  const monitorList = monitors.data?.items;
  const names = useMemo(
    () => new Map((monitorList ?? []).map((monitor) => [monitor.id, monitor.name])),
    [monitorList],
  );

  /** Changes some address-bar values. null removes one. */
  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    setParams(next);
  }

  // A new filter always starts again at page 1.
  const onStatus = (value: string) =>
    update({ status: value === "all" ? null : value, page: null });
  const onMonitor = (value: string) => update({ monitor: value, page: null });
  const onPage = (value: number) => update({ page: value === 1 ? null : String(value) });
  const clearFilters = () => setParams(new URLSearchParams());

  function renderPage(data: IncidentPage) {
    if (data.items.length === 0) {
      if (page > 1) {
        return (
          <EmptyState
            icon="📄"
            title="This page is empty"
            description="Some incidents may have been removed since you opened it."
            action={<GlassButton onClick={() => onPage(1)}>Go to the first page</GlassButton>}
          />
        );
      }
      if (filtered) {
        return (
          <EmptyState
            icon="🔎"
            title="No incidents match these filters"
            description="Try a different status or monitor."
            action={<GlassButton onClick={clearFilters}>Clear filters</GlassButton>}
          />
        );
      }
      return (
        <EmptyState
          icon="✅"
          title="No incidents yet"
          description="When a monitor goes down, the outage shows up here."
        />
      );
    }
    return (
      <>
        <ul className="incident-rows" aria-label="Incidents">
          {data.items.map((incident) => (
            <IncidentRow
              key={incident.id}
              incident={incident}
              monitorName={names.get(incident.monitor_id) ?? "Unknown monitor"}
            />
          ))}
        </ul>
        {data.total > PAGE_SIZE && <Pager page={page} total={data.total} onPage={onPage} />}
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Incidents</h1>
          <p className="page-sub">
            {query.data ? `${query.data.total} found` : "Outages across all your monitors"}
          </p>
        </div>
      </div>

      <GlassCard className="filters" aria-label="Filters" role="group">
        <div className="field">
          <label className="field__label" htmlFor="incident-status">
            Status
          </label>
          <select
            id="incident-status"
            className="field__input"
            value={status}
            onChange={(event) => onStatus(event.target.value)}
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="field__label" htmlFor="incident-monitor">
            Monitor
          </label>
          <select
            id="incident-monitor"
            className="field__input"
            value={monitorId}
            onChange={(event) => onMonitor(event.target.value)}
          >
            <option value="">All monitors</option>
            {(monitorList ?? []).map((monitor) => (
              <option key={monitor.id} value={monitor.id}>
                {monitor.name}
              </option>
            ))}
          </select>
        </div>
        {filtered && (
          <GlassButton variant="secondary" onClick={clearFilters}>
            Clear filters
          </GlassButton>
        )}
      </GlassCard>

      <GlassCard>
        <Loadable query={query}>{renderPage}</Loadable>
      </GlassCard>
    </>
  );
}
