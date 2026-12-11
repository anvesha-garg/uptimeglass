import type { ChannelCreated } from "../../api/alertChannels";
import { GlassButton } from "../glass/GlassButton";
import { GlassModal } from "../glass/GlassModal";
import { CopyButton } from "./CopyButton";

interface SecretModalProps {
  channel: ChannelCreated;
  onClose: () => void;
}

/** Shows the webhook signing secret. The server never returns it again. */
export function SecretModal({ channel, onClose }: SecretModalProps) {
  return (
    <GlassModal open onClose={onClose} title="Save your signing secret">
      <div className="monitor-form">
        <p>
          This is the only time the secret is shown. Use it to check the{" "}
          <code>X-UptimeGlass-Signature</code> header on every request we send to{" "}
          <strong>{channel.target}</strong>.
        </p>
        <code className="secret" data-testid="webhook-secret">
          {channel.secret}
        </code>
        <div className="monitor-form__actions">
          <CopyButton text={channel.secret ?? ""} label="Copy secret" />
          <GlassButton onClick={onClose}>I have saved it</GlassButton>
        </div>
      </div>
    </GlassModal>
  );
}
