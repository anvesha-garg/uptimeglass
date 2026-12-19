import type { ExplainWindow } from "../../api/ai";
import { useExplainAnomaly } from "../../hooks/useAi";
import { formatMs } from "../../lib/detailFormat";
import { aiErrorMessage } from "../../lib/ai";
import { GlassButton } from "../glass/GlassButton";
import { AiNote, AiText } from "./AiNote";

interface ExplainPanelProps {
  monitorId: string;
  window: ExplainWindow;
}

function formatHour(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ExplainPanel({ monitorId, window }: ExplainPanelProps) {
  const explain = useExplainAnomaly(monitorId);

  return (
    <div className="ai-panel" data-testid="explain-panel">
      <div className="ai-panel__head">
        <GlassButton
          variant="secondary"
          loading={explain.isPending}
          onClick={() => explain.mutate(window)}
        >
          {explain.data ? "Explain again" : "Explain anomalies"}
        </GlassButton>
        <span className="page-sub">AI looks at the last {window}.</span>
      </div>

      {explain.isError && <p role="alert">{aiErrorMessage(explain.error)}</p>}

      {explain.data && (
        <div aria-live="polite">
          <AiText text={explain.data.explanation} />
          {explain.data.anomalies.length > 0 && (
            <ul className="ai-list" aria-label="Unusual hours">
              {explain.data.anomalies.map((a) => (
                <li key={a.time}>
                  {formatHour(a.time)}: p95 {formatMs(a.p95_ms)}, {a.failures} failed of{" "}
                  {a.checks} checks
                </li>
              ))}
            </ul>
          )}
          <AiNote cached={explain.data.cached} />
        </div>
      )}
    </div>
  );
}
