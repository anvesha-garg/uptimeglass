import { useState } from "react";
import type { FormEvent } from "react";

import type { AlertChannel } from "../../api/alertChannels";
import { useSendCode, useVerifyChannel } from "../../hooks/useAlertChannels";
import { errorMessage } from "../../lib/errors";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { GlassModal } from "../glass/GlassModal";
import { useToast } from "../glass/toast-context";

interface VerifyEmailModalProps {
  channel: AlertChannel;
  onClose: () => void;
}

/** Mount this only while it is open. */
export function VerifyEmailModal({ channel, onClose }: VerifyEmailModalProps) {
  const [code, setCode] = useState("");
  const [localError, setLocalError] = useState<string | undefined>();
  const verify = useVerifyChannel();
  const resend = useSendCode();
  const { show } = useToast();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const value = code.trim();
    if (!/^\d{6}$/.test(value)) {
      setLocalError("Enter the 6-digit code from the email.");
      return;
    }
    setLocalError(undefined);
    verify.mutate(
      { id: channel.id, code: value },
      {
        onSuccess: () => {
          show("Email verified.", "success");
          onClose();
        },
      },
    );
  }

  function onResend() {
    resend.mutate(channel.id, {
      onSuccess: () => show("A new code is on its way.", "success"),
    });
  }

  // The server's wording is clear for every case: wrong code, expired, too many tries, too soon.
  const serverError = verify.error ?? resend.error;

  return (
    <GlassModal open onClose={onClose} title="Verify your email">
      <form className="monitor-form" onSubmit={onSubmit} noValidate>
        <p className="page-sub">
          Enter the 6-digit code we sent to <strong>{channel.target}</strong>. It works for 15
          minutes.
        </p>
        <GlassInput
          label="Verification code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          error={localError}
        />
        {serverError && (
          <p className="form-error" role="alert">
            {errorMessage(serverError)}
          </p>
        )}
        <div className="monitor-form__actions">
          <GlassButton type="submit" loading={verify.isPending}>
            Verify
          </GlassButton>
          <GlassButton variant="secondary" loading={resend.isPending} onClick={onResend}>
            Send a new code
          </GlassButton>
        </div>
      </form>
    </GlassModal>
  );
}
