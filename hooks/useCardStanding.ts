import { useMyCardRequests } from "@/hooks/useCardRequests";
import { useMyCards } from "@/hooks/useCards";
import { useAllPages } from "./useAllPages";

/**
 * Every card and card request of the signed-in owner, all pages loaded: deciding whether another
 * request is allowed needs the whole history, not just the first page. `ready` is false until both
 * are complete, so nothing is offered on partial data.
 */
export function useCardStanding() {
  const cards = useMyCards({});
  const requests = useMyCardRequests({});
  const cardPages = useAllPages(cards);
  const requestPages = useAllPages(requests);
  return {
    cards: cards.data ?? [],
    requests: requests.data ?? [],
    ready: cardPages.ready && requestPages.ready,
    failed: cardPages.failed || requestPages.failed,
    refetch: () => { void cards.refetch(); void requests.refetch(); },
  };
}
