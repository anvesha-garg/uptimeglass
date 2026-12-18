import type { StatusPage } from "../../api/statusPages";
import { cx } from "../../lib/cx";
import { publicUrl } from "../../lib/statusPage";
import { CopyButton } from "../alerts/CopyButton";
import { GlassButton } from "../glass/GlassButton";
import { GlassCard } from "../glass/GlassCard";

interface StatusPageCardProps {
  page: StatusPage;
  onEdit: () => void;
  onDelete: () => void;
}

export function StatusPageCard({
  page,
  onEdit,
  onDelete,
}: StatusPageCardProps) {
  const url = publicUrl(page.slug);
  const count = page.monitors.length;

  return (
    <li>
      <GlassCard className="channel-card">
        <div className="channel-card__main">
          <div className="monitor-card__title">
            <h2 className="monitor-card__name">{page.title}</h2>
            {/* Written out, so the state is never shown by color alone. */}
            <span
              className={cx(
                "badge",
                page.is_public ? "badge--up" : "badge--pending",
              )}
            >
              {page.is_public ? "Public" : "Private"}
            </span>
          </div>
          <p className="monitor-card__url">
            {page.is_public ? (
              <a href={url} target="_blank" rel="noreferrer">
                {url}
              </a>
            ) : (
              url
            )}
          </p>
          <p className="monitor-card__meta">
            {count === 1 ? "1 monitor" : `${count} monitors`}
            {!page.is_public && " · Hidden from the public"}
          </p>
        </div>
        <div className="monitor-card__actions">
          {page.is_public && <CopyButton text={url} label="Copy link" />}
          <GlassButton variant="secondary" onClick={onEdit}>
            Edit
          </GlassButton>
          <GlassButton variant="danger" onClick={onDelete}>
            Delete
          </GlassButton>
        </div>
      </GlassCard>
    </li>
  );
}
