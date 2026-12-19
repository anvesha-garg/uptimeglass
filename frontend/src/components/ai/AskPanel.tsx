import { useState } from "react";
import type { FormEvent } from "react";

import { useAskMonitor } from "../../hooks/useAi";
import { aiErrorMessage, isQuestionValid, QUESTION_MAX } from "../../lib/ai";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { AiNote, AiText } from "./AiNote";

export function AskPanel({ monitorId }: { monitorId: string }) {
  const [question, setQuestion] = useState("");
  const ask = useAskMonitor(monitorId);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (isQuestionValid(question) && !ask.isPending) ask.mutate(question.trim());
  }

  return (
    <div className="ai-panel" data-testid="ask-panel">
      <form className="ai-form" onSubmit={submit}>
        <GlassInput
          label="Your question"
          value={question}
          maxLength={QUESTION_MAX}
          placeholder="For example: was this site slow yesterday?"
          onChange={(event) => setQuestion(event.target.value)}
        />
        <GlassButton
          type="submit"
          loading={ask.isPending}
          disabled={!isQuestionValid(question)}
        >
          Ask
        </GlassButton>
      </form>

      {ask.isError && <p role="alert">{aiErrorMessage(ask.error)}</p>}

      {ask.data && (
        <div aria-live="polite">
          <AiText text={ask.data.answer} />
          <AiNote />
        </div>
      )}
    </div>
  );
}
