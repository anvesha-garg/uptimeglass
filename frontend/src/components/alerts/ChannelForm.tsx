import { useId, useState } from "react";
import type { FormEvent } from "react";

import { ApiError } from "../../api/client";
import type { ChannelCreated, ChannelInput, ChannelType } from "../../api/alertChannels";
import { useCreateChannel } from "../../hooks/useAlertChannels";
import { errorMessage } from "../../lib/errors";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { GlassModal } from "../glass/GlassModal";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_PATTERN = /^https?:\/\/\S+$/i;

interface ChannelFormProps {
  onClose: () => void;
  onCreated: (channel: ChannelCreated) => void;
}

/** Mount this only while it is open, so every opening starts with an empty form. */
export function ChannelForm({ onClose, onCreated }: ChannelFormProps) {
  const [type, setType] = useState<ChannelType>("email");
  const [address, setAddress] = useState("");
  const [url, setUrl] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const create = useCreateChannel();
  const typeId = useId();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFieldError(undefined);

    let input: ChannelInput;
    if (type === "email") {
      const value = address.trim();
      if (!EMAIL_PATTERN.test(value)) {
        setFieldError("Enter a valid email address.");
        return;
      }
      input = { type, address: value };
    } else if (type === "webhook") {
      const value = url.trim();
      if (!URL_PATTERN.test(value)) {
        setFieldError("Enter a full URL that starts with http:// or https://.");
        return;
      }
      input = { type, url: value };
    } else {
      input = { type };
    }

    create.mutate(input, {
      onSuccess: onCreated,
      onError: (error) => {
        // A refused address belongs next to the field. Other errors show above the buttons.
        if (error instanceof ApiError && error.code === "invalid_url") {
          setFieldError(error.message);
        }
      },
    });
  }

  const isUrlError = create.error instanceof ApiError && create.error.code === "invalid_url";
  const formError = create.error && !isUrlError ? errorMessage(create.error) : null;

  return (
    <GlassModal open onClose={onClose} title="Add alert channel">
      <form className="monitor-form" onSubmit={onSubmit} noValidate>
        <div className="field">
          <label htmlFor={typeId} className="field__label">
            Type
          </label>
          <select
            id={typeId}
            className="field__input"
            value={type}
            onChange={(event) => {
              setType(event.target.value as ChannelType);
              setFieldError(undefined);
            }}
          >
            <option value="email">Email</option>
            <option value="webhook">Webhook</option>
            <option value="telegram">Telegram</option>
          </select>
        </div>

        {type === "email" && (
          <GlassInput
            label="Email address"
            type="email"
            autoComplete="email"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            error={fieldError}
            hint="We send a 6-digit code to confirm it is yours."
          />
        )}
        {type === "webhook" && (
          <GlassInput
            label="Webhook URL"
            inputMode="url"
            autoComplete="off"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            error={fieldError}
            placeholder="https://example.com/hooks/uptime"
            hint="We send a signed POST request. The signing secret is shown once, after you create it."
          />
        )}
        {type === "telegram" && (
          <p className="page-sub">
            After you create it, you get a link code. Send it to the bot in Telegram to connect
            your chat.
          </p>
        )}

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <div className="monitor-form__actions">
          <GlassButton type="submit" loading={create.isPending}>
            Create channel
          </GlassButton>
          <GlassButton variant="secondary" onClick={onClose}>
            Cancel
          </GlassButton>
        </div>
      </form>
    </GlassModal>
  );
}
