/** AI text is shown as plain text (React escapes it), with a reminder that it can be wrong. */
export function AiText({ text }: { text: string }) {
  return <p className="ai-text">{text}</p>;
}

export function AiNote({ cached }: { cached?: boolean }) {
  return (
    <p className="ai-note">
      Written by AI from your monitoring numbers. It can be wrong, so check the data.
      {cached ? " Saved result from a few minutes ago." : ""}
    </p>
  );
}
