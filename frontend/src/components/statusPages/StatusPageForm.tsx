import { useId, useState } from "react";
import type { FormEvent } from "react";

import { ApiError } from "../../api/client";
import type { StatusPage, StatusPageInput } from "../../api/statusPages";
import { useMonitors } from "../../hooks/useMonitors";
import { useSaveStatusPage } from "../../hooks/useStatusPages";
import { errorMessage } from "../../lib/errors";
import { publicUrl, slugError } from "../../lib/statusPage";
import { GlassButton } from "../glass/GlassButton";
import { GlassInput } from "../glass/GlassInput";
import { GlassModal } from "../glass/GlassModal";
import { MonitorPicker } from "./MonitorPicker";
import type { Selection } from "./MonitorPicker";

interface StatusPageFormProps {
  /** Set to edit this page. Leave out to create a new one. */
  page?: StatusPage;
  onClose: () => void;
  onSaved: (page: StatusPage) => void;
}

/** Mount this only while it is open, so every opening starts from the right values. */
export function StatusPageForm({
  page,
  onClose,
  onSaved,
}: StatusPageFormProps) {
  const [slug, setSlug] = useState(page?.slug ?? "");
  const [title, setTitle] = useState(page?.title ?? "");
  const [description, setDescription] = useState(page?.description ?? "");
  const [isPublic, setIsPublic] = useState(page?.is_public ?? true);
  const [selection, setSelection] = useState<Selection[]>(
    () =>
      page?.monitors.map((m) => ({
        monitor_id: m.monitor_id,
        display_name: m.display_name ?? "",
      })) ?? [],
  );
  const [slugProblem, setSlugProblem] = useState<string | undefined>();
  const [titleProblem, setTitleProblem] = useState<string | undefined>();

  const monitors = useMonitors();
  const save = useSaveStatusPage(page?.id ?? null);
  const publicId = useId();

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanSlug = slug.trim();
    const cleanTitle = title.trim();
    const slugMessage = slugError(cleanSlug);
    const titleMessage = cleanTitle ? undefined : "Enter a title.";
    setSlugProblem(slugMessage ?? undefined);
    setTitleProblem(titleMessage);
    if (slugMessage || titleMessage) return;

    const input: StatusPageInput = {
      slug: cleanSlug,
      title: cleanTitle,
      description: description.trim() || null,
      is_public: isPublic,
      monitors: selection.map((item) => ({
        monitor_id: item.monitor_id,
        display_name: item.display_name.trim() || null,
      })),
    };
    save.mutate(input, {
      onSuccess: onSaved,
      onError: (error) => {
        // A taken address belongs next to the field. Other errors show above the buttons.
        if (error instanceof ApiError && error.code === "slug_taken") {
          setSlugProblem(error.message);
        }
      },
    });
  }

  const isSlugTaken =
    save.error instanceof ApiError && save.error.code === "slug_taken";
  const formError =
    save.error && !isSlugTaken ? errorMessage(save.error) : null;
  const slugChanged = page !== undefined && slug.trim() !== page.slug;

  return (
    <GlassModal
      open
      onClose={onClose}
      title={page ? "Edit status page" : "New status page"}
    >
      <form className="monitor-form" onSubmit={onSubmit} noValidate>
        <GlassInput
          label="Address"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={slug}
          onChange={(event) => setSlug(event.target.value)}
          error={slugProblem}
          placeholder="my-company"
          hint={
            slugChanged
              ? "Changing the address breaks links you already shared."
              : `Your page will be at ${publicUrl(slug.trim() || "my-company")}`
          }
        />
        <GlassInput
          label="Title"
          maxLength={100}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          error={titleProblem}
          placeholder="My Company status"
        />
        <GlassInput
          label="Description (optional)"
          maxLength={500}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          hint="A short sentence shown under the title."
        />

        <div className="field">
          <label className="check" htmlFor={publicId}>
            <input
              id={publicId}
              type="checkbox"
              checked={isPublic}
              onChange={(event) => setIsPublic(event.target.checked)}
            />
            <span>Public: anyone with the link can see this page</span>
          </label>
          <p className="field__hint">
            Visitors see names, status, uptime and incident times. Never your
            URLs.
          </p>
        </div>

        {monitors.isPending ? (
          <p className="page-sub">Loading your monitors…</p>
        ) : monitors.isError ? (
          <p className="form-error" role="alert">
            {errorMessage(monitors.error)}
          </p>
        ) : (
          <MonitorPicker
            monitors={monitors.data.items}
            value={selection}
            onChange={setSelection}
          />
        )}

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <div className="monitor-form__actions">
          <GlassButton type="submit" loading={save.isPending}>
            {page ? "Save changes" : "Create page"}
          </GlassButton>
          <GlassButton variant="secondary" onClick={onClose}>
            Cancel
          </GlassButton>
        </div>
      </form>
    </GlassModal>
  );
}
