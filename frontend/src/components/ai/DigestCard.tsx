import { useAiEnabled, useDigest } from "../../hooks/useAi";
import { aiErrorMessage } from "../../lib/ai";
import { GlassButton } from "../glass/GlassButton";
import { GlassCard } from "../glass/GlassCard";
import { AiNote, AiText } from "./AiNote";

/** The weekly digest. It is made on request (one click), never automatically. */
export function DigestCard() {
  const enabled = useAiEnabled();
  const digest = useDigest();

  if (!enabled) return null;

  return (
    <GlassCard aria-labelledby="digest-heading" data-testid="digest-card">
      <h2 id="digest-heading" className="section-title">
        Weekly health digest
      </h2>
      <div className="ai-panel__head">
        <GlassButton
          variant="secondary"
          loading={digest.isPending}
          onClick={() => digest.mutate()}
        >
          {digest.data ? "Refresh digest" : "Generate digest"}
        </GlassButton>
        <span className="page-sub">Last 7 days, compared with the week before.</span>
      </div>

      {digest.isError && <p role="alert">{aiErrorMessage(digest.error)}</p>}

      {digest.data && (
        <div aria-live="polite">
          <AiText text={digest.data.digest} />
          <AiNote cached={digest.data.cached} />
        </div>
      )}
    </GlassCard>
  );
}
