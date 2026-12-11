import { useState } from "react";
import { Link } from "react-router-dom";

import type { AlertChannel } from "../../api/alertChannels";
import {
  useChannels,
  useMonitorChannels,
  useSetMonitorChannels,
} from "../../hooks/useAlertChannels";
import { channelSummary } from "../../lib/channels";
import { errorMessage } from "../../lib/errors";
import { GlassButton } from "../glass/GlassButton";
import { Skeleton } from "../glass/Skeleton";
import { useToast } from "../glass/toast-context";

interface EditorProps {
  monitorId: string;
  channels: AlertChannel[];
  linkedIds: string[];
}

function Editor({ monitorId, channels, linkedIds }: EditorProps) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(linkedIds));
  const save = useSetMonitorChannels(monitorId);
  const { show } = useToast();

  const changed =
    selected.size !== linkedIds.length || linkedIds.some((id) => !selected.has(id));

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function onSave() {
    save.mutate([...selected], {
      onSuccess: () => show("Alerts updated.", "success"),
      onError: (error) => show(errorMessage(error), "error"),
    });
  }

  return (
    <div className="channel-picks">
      <fieldset className="channel-picks__group">
        <legend className="sr-only">Alert channels for this monitor</legend>
        {channels.map((channel) => {
          const checked = selected.has(channel.id);
          // Only verified channels can be chosen. One that is already chosen can still be removed.
          const disabled = !channel.is_verified && !checked;
          return (
            <label key={channel.id} className="channel-pick">
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggle(channel.id)}
              />
              <span>{channelSummary(channel)}</span>
              {!channel.is_verified && <span className="page-sub">(verify it first)</span>}
            </label>
          );
        })}
      </fieldset>
      <div>
        <GlassButton loading={save.isPending} disabled={!changed} onClick={onSave}>
          Save alerts
        </GlassButton>
      </div>
    </div>
  );
}

/** Choose which alert channels get this monitor's incident alerts. */
export function MonitorAlerts({ monitorId }: { monitorId: string }) {
  const channels = useChannels();
  const linked = useMonitorChannels(monitorId);

  if (channels.isPending || linked.isPending) {
    return (
      <div className="skeleton-stack" aria-busy="true">
        <Skeleton width="50%" />
        <Skeleton width="35%" />
      </div>
    );
  }

  if (channels.isError || linked.isError) {
    return (
      <div className="error-card">
        <p role="alert">{errorMessage(channels.error ?? linked.error)}</p>
        <GlassButton
          variant="secondary"
          onClick={() => {
            void channels.refetch();
            void linked.refetch();
          }}
        >
          Try again
        </GlassButton>
      </div>
    );
  }

  if (channels.data.items.length === 0) {
    return (
      <p className="page-sub">
        No alert channels yet.{" "}
        <Link className="nav-link" to="/alerts">
          Add a channel
        </Link>{" "}
        to get alerts when this monitor goes down.
      </p>
    );
  }

  const linkedIds = linked.data.items.map((channel) => channel.id);
  return (
    // A new key starts the checkboxes again from the saved choice, after a save or a delete.
    <Editor
      key={linkedIds.join(",")}
      monitorId={monitorId}
      channels={channels.data.items}
      linkedIds={linkedIds}
    />
  );
}
