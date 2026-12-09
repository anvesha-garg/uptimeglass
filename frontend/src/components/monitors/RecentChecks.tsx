import type { CheckRow } from "../../api/monitorDetail";
import { formatMs } from "../../lib/detailFormat";
import { timeAgo } from "../../lib/format";
import { EmptyState } from "../glass/EmptyState";

export function RecentChecks({ checks }: { checks: CheckRow[] }) {
  if (checks.length === 0) {
    return (
      <EmptyState
        title="No checks yet"
        description="The first check runs within a few seconds of creating the monitor."
      />
    );
  }

  return (
    <div className="table-wrap">
      <table className="checks-table">
        <caption className="sr-only">Recent checks</caption>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Result</th>
            <th scope="col">Status</th>
            <th scope="col">Latency</th>
            <th scope="col">Error</th>
          </tr>
        </thead>
        <tbody>
          {checks.map((check) => (
            <tr key={check.id}>
              <td>
                <time dateTime={check.checked_at} title={new Date(check.checked_at).toLocaleString()}>
                  {timeAgo(check.checked_at)}
                </time>
              </td>
              <td className={check.success ? "result result--ok" : "result result--bad"}>
                {check.success ? "Success" : "Failed"}
              </td>
              <td>{check.status_code ?? "–"}</td>
              <td>{formatMs(check.latency_ms)}</td>
              <td title={check.error_detail ?? undefined}>{check.error_type ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
