import { useEffect } from "react";

type PagedQuery = {
  isSuccess: boolean;
  isError: boolean;
  isPending: boolean;
  isRefetching: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
};

/**
 * Loads every page of a list, for rules that need the whole list and not just the first page.
 * `ready` is false until it is complete; `failed` means it can't be completed (an error, or no
 * permission to view it). Pass `found` to stop early once the rule already has its answer.
 */
export function useAllPages(query: PagedQuery, found = false) {
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  useEffect(() => {
    if (!found && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [found, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  // A query that isn't allowed to run never starts, so it can't become ready.
  const unavailable = query.isPending && query.fetchStatus === "idle";
  return {
    ready: query.isSuccess && (found || !hasNextPage),
    failed: unavailable || query.isError || isFetchNextPageError,
  };
}
