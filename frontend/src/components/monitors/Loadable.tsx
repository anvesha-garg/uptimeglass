import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { errorMessage } from "../../lib/errors";
import { GlassButton } from "../glass/GlassButton";
import { Skeleton } from "../glass/Skeleton";

interface LoadableProps<T> {
  query: UseQueryResult<T, Error>;
  children: (data: T) => ReactNode;
}

/** The same three states for every section: loading, error with retry, and the content. */
export function Loadable<T>({ query, children }: LoadableProps<T>) {
  if (query.isPending) {
    return (
      <div className="skeleton-stack" aria-busy="true">
        <Skeleton width="60%" />
        <Skeleton />
        <Skeleton width="80%" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="error-card">
        <p role="alert">{errorMessage(query.error)}</p>
        <GlassButton variant="secondary" onClick={() => query.refetch()}>
          Try again
        </GlassButton>
      </div>
    );
  }
  return <>{children(query.data)}</>;
}
