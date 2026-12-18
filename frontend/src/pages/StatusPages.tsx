import { useState } from "react";

import type { StatusPage } from "../api/statusPages";
import { EmptyState } from "../components/glass/EmptyState";
import { GlassButton } from "../components/glass/GlassButton";
import { GlassCard } from "../components/glass/GlassCard";
import { GlassModal } from "../components/glass/GlassModal";
import { Skeleton } from "../components/glass/Skeleton";
import { useToast } from "../components/glass/toast-context";
import { StatusPageCard } from "../components/statusPages/StatusPageCard";
import { StatusPageForm } from "../components/statusPages/StatusPageForm";
import { useDeleteStatusPage, useStatusPages } from "../hooks/useStatusPages";
import { errorMessage } from "../lib/errors";
import { MAX_PAGES } from "../lib/statusPage";

export function StatusPages() {
  const query = useStatusPages();
  const remove = useDeleteStatusPage();
  const { show } = useToast();

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<StatusPage | null>(null);
  const [toDelete, setToDelete] = useState<StatusPage | null>(null);

  const pages = query.data?.items ?? [];
  const atLimit = pages.length >= MAX_PAGES;

  function confirmDelete() {
    if (!toDelete) return;
    remove.mutate(toDelete.id, {
      onSuccess: () => {
        show("Status page deleted.", "success");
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
  } else if (pages.length === 0) {
    content = (
      <GlassCard>
        <EmptyState
          icon="🌐"
          title="No status pages yet"
          description="A status page lets your customers see if your services are up, without logging in."
          action={
            <GlassButton onClick={() => setCreating(true)}>
              Create your first page
            </GlassButton>
          }
        />
      </GlassCard>
    );
  } else {
    content = (
      <ul className="monitor-list" aria-label="Status pages">
        {pages.map((page) => (
          <StatusPageCard
            key={page.id}
            page={page}
            onEdit={() => setEditing(page)}
            onDelete={() => setToDelete(page)}
          />
        ))}
      </ul>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Status pages</h1>
          <p className="page-sub">
            {query.data
              ? `${pages.length} of ${MAX_PAGES} pages`
              : "Public pages your customers can check"}
          </p>
        </div>
        <GlassButton disabled={atLimit} onClick={() => setCreating(true)}>
          New status page
        </GlassButton>
      </div>

      {content}

      {creating && (
        <StatusPageForm
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            show("Status page created.", "success");
          }}
        />
      )}
      {editing && (
        <StatusPageForm
          key={editing.id}
          page={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            show("Status page saved.", "success");
          }}
        />
      )}

      <GlassModal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title="Delete status page?"
      >
        <p>
          “{toDelete?.title}” will stop working for everyone who has its link.
          Your monitors are not affected.
        </p>
        <div className="monitor-form__actions">
          <GlassButton
            variant="danger"
            loading={remove.isPending}
            onClick={confirmDelete}
          >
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
