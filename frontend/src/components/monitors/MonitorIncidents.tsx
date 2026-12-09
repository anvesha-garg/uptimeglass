import type { Incident } from "../../api/incidents";
import { formatDuration } from "../../lib/detailFormat";
import { timeAgo } from "../../lib/format";

export function MonitorIncidents({ incidents }: { incidents: Incident[] }) {
  if (incidents.length === 0) {
    return <p className="page-sub">No incidents. This monitor has had no outages.</p>;
  }

  return (
    <ul className="incident-list">
      {incidents.map((incident) => (
        <li key={incident.id} className="incident-list__item">
          <span
            className={
              incident.status === "open" ? "result result--bad" : "result result--ok"
            }
          >
            {incident.status === "open" ? "Open" : "Resolved"}
          </span>
          <span className="incident-list__cause">{incident.cause}</span>
          <span className="page-sub">
            Started {timeAgo(incident.started_at)} · lasted{" "}
            {formatDuration(incident.started_at, incident.resolved_at)}
          </span>
        </li>
      ))}
    </ul>
  );
}
