import { GlassButton } from "../glass/GlassButton";
import { useToast } from "../glass/toast-context";

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const { show } = useToast();

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      show("Copied.", "success");
    } catch {
      // Clipboard access can be refused, so tell the user what to do instead.
      show("Could not copy. Select the text and copy it by hand.", "error");
    }
  }

  return (
    <GlassButton variant="secondary" onClick={copy}>
      {label}
    </GlassButton>
  );
}
