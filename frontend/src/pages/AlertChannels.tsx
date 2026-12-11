import { useState } from "react";

import type { AlertChannel, ChannelCreated } from "../api/alertChannels";
import { ChannelCard } from "../components/alerts/ChannelCard";
import { ChannelForm } from "../components/alerts/ChannelForm";
import { SecretModal } from "../components/alerts/SecretModal";
import { VerifyEmailModal } from "../components/alerts/VerifyEmailModal";
import { EmptyState } from "../components/glass/EmptyState";
import { GlassButton } from "../components/glass/GlassButton";
import { GlassCard } from "../components/glass/GlassCard";
import { GlassModal } from "../components/glass/GlassModal";
import { Skeleton } from "../components/glass/Skeleton";
import { useToast } from "../components/glass/toast-context";
import {
  useChannels,
  useDeleteChannel,
  useSendCode,
  useTestChannel,
} from "../hooks/useAlertChannels";
import { TYPE_LABEL } from "../lib/channels";
import { errorMessage } from "../lib/errors";

const MAX_CHANNELS = 10; // the backend enforces this too

export function AlertChannels() {
  const query = useChannels();
  const sendCode = useSendCode();
  const test = useTestChannel();
  const remove = useDeleteChannel();
  const { show } = useToast();

  const [formOpen, setFormOpen] = useState(false);
  const [secretFor, setSecretFor] = useState<ChannelCreated | null>(null);
  const [verifying, setVerifying] = useState<AlertChannel | null>(null);
  const [toDelete, setToDelete] = useState<AlertChannel | null>(null);

  const channels = query.data?.items ?? [];
  const atLimit = channels.length >= MAX_CHANNELS;

  function onCreated(channel: ChannelCreated) {
    setFormOpen(false);
    if (channel.secret) {
      setSecretFor(channel); // the only time the secret can be seen
    } else if (channel.type === "email") {
      show("Channel added. Send a code to verify the address.", "info");
    } else {
      show("Channel added. Send the link code to the bot to connect your chat.", "info");
    }
  }

  function onSendCode(channel: AlertChannel) {
    sendCode.mutate(channel.id, {
      onSuccess: () => {
        show(`Code sent to ${channel.target}.`, "success");
        setVerifying(channel);
      },
      onError: (error) => show(errorMessage(error), "error"),
    });
  }

  function onTest(channel: AlertChannel) {
    test.mutate(channel.id, {
      onSuccess: () => show("Test message sent.", "success"),
      onError: (error) => show(errorMessage(error), "error"),
    });
  }

  function confirmDelete() {
    if (!toDelete) return;
    remove.mutate(toDelete.id, {
      onSuccess: () => {
        show("Channel deleted.", "success");
        setToDelete(null);
      },
      onError: (error) => show(errorMessage(error), "error"),
    });
  }

  let content;
  if (query.isPending) {
    content = (
      <GlassCard aria-busy="true">
        <div className="skeleton-stack">
          <Skeleton width="40%" height="1.25rem" />
          <Skeleton width="70%" />
          <Skeleton width="55%" />
        </div>
      </GlassCard>
    );
  } else if (query.isError) {
    content = (
      <GlassCard className="error-card">
        <p role="alert">{errorMessage(query.error)}</p>
        <GlassButton variant="secondary" onClick={() => query.refetch()}>
          Try again
        </GlassButton>
      </GlassCard>
    );
  } else if (channels.length === 0) {
    content = (
      <GlassCard>
        <EmptyState
          icon="🔔"
          title="No alert channels yet"
          description="Add an email, webhook or Telegram channel to hear about outages."
          action={<GlassButton onClick={() => setFormOpen(true)}>Add your first channel</GlassButton>}
        />
      </GlassCard>
    );
  } else {
    content = (
      <ul className="monitor-list" aria-label="Alert channels">
        {channels.map((channel) => (
          <ChannelCard
            key={channel.id}
            channel={channel}
            sendingCode={sendCode.isPending && sendCode.variables === channel.id}
            testing={test.isPending && test.variables === channel.id}
            onSendCode={() => onSendCode(channel)}
            onEnterCode={() => setVerifying(channel)}
            onTest={() => onTest(channel)}
            onDelete={() => setToDelete(channel)}
          />
        ))}
      </ul>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Alert channels</h1>
          <p className="page-sub">
            {query.data
              ? `${channels.length} of ${MAX_CHANNELS} channels`
              : "Where UptimeGlass sends outage alerts"}
          </p>
        </div>
        <GlassButton disabled={atLimit} onClick={() => setFormOpen(true)}>
          Add channel
        </GlassButton>
      </div>

      {content}

      {formOpen && <ChannelForm onClose={() => setFormOpen(false)} onCreated={onCreated} />}
      {secretFor && <SecretModal channel={secretFor} onClose={() => setSecretFor(null)} />}
      {verifying && (
        <VerifyEmailModal
          key={verifying.id}
          channel={verifying}
          onClose={() => setVerifying(null)}
        />
      )}

      <GlassModal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title="Delete alert channel?"
      >
        <p>
          This removes the {toDelete ? TYPE_LABEL[toDelete.type].toLowerCase() : ""} channel “
          {toDelete?.target}” and stops alerts to it from every monitor.
        </p>
        <div className="monitor-form__actions">
          <GlassButton variant="danger" loading={remove.isPending} onClick={confirmDelete}>
            Delete
          </GlassButton>
          <GlassButton variant="secondary" onClick={() => setToDelete(null)}>
            Cancel
          </GlassButton>
        </div>
      </GlassModal>
    </>
  );
}
