import type { AlertChannel } from "../../api/alertChannels";
import { cx } from "../../lib/cx";
import { TYPE_LABEL } from "../../lib/channels";
import { GlassButton } from "../glass/GlassButton";
import { GlassCard } from "../glass/GlassCard";
import { CopyButton } from "./CopyButton";

interface ChannelCardProps {
  channel: AlertChannel;
  sendingCode: boolean;
  testing: boolean;
  onSendCode: () => void;
  onEnterCode: () => void;
  onTest: () => void;
  onDelete: () => void;
}

export function ChannelCard({
  channel,
  sendingCode,
  testing,
  onSendCode,
  onEnterCode,
  onTest,
  onDelete,
}: ChannelCardProps) {
  const verified = channel.is_verified;
  const startCommand = channel.link_code ? `/start ${channel.link_code}` : null;

  return (
    <li>
      <GlassCard className="channel-card">
        <div className="channel-card__main">
          <div className="monitor-card__title">
            <h2 className="monitor-card__name">{TYPE_LABEL[channel.type]}</h2>
            {/* The status is written out, so it is never shown by color alone. */}
            <span className={cx("badge", verified ? "badge--up" : "badge--pending")}>
              {verified ? "Verified" : "Not verified"}
            </span>
          </div>
          <p className="monitor-card__url">{channel.target}</p>

          {channel.type === "email" && !verified && (
            <p className="page-sub">Verify this address to receive alerts.</p>
          )}
          {channel.type === "telegram" && !verified && startCommand && (
            <div className="channel-card__link">
              <p className="page-sub">
                Open the UptimeGlass bot in Telegram and send this message. This page updates by
                itself once your chat is linked.
              </p>
              <div className="channel-card__code">
                <code className="secret">{startCommand}</code>
                <CopyButton text={startCommand} />
              </div>
            </div>
          )}
        </div>

        <div className="monitor-card__actions">
          {channel.type === "email" && !verified && (
            <>
              <GlassButton loading={sendingCode} onClick={onSendCode}>
                Send code
              </GlassButton>
              <GlassButton variant="secondary" onClick={onEnterCode}>
                Enter code
              </GlassButton>
            </>
          )}
          {verified && (
            <GlassButton variant="secondary" loading={testing} onClick={onTest}>
              Send test
            </GlassButton>
          )}
          <GlassButton variant="danger" onClick={onDelete}>
            Delete
          </GlassButton>
        </div>
      </GlassCard>
    </li>
  );
}
