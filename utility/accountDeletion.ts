/** The DEV backend's public deletion page; also right for any build that still uses the DEV API. */
const DEV_API_HOST = "dev-api-sp.auete.store";
const DEV_DELETION_URL = "https://dev-admin-sp.auete.store/delete-account";

/**
 * Handoff 30: the public "delete my account and data" page for this build's backend. The page
 * verifies the member by an emailed code, so nothing about them is ever put in the address.
 * Null when a production backend is set without EXPO_PUBLIC_ACCOUNT_DELETION_URL.
 */
export function accountDeletionUrl(configured = process.env.EXPO_PUBLIC_ACCOUNT_DELETION_URL, apiOrigin = process.env.EXPO_PUBLIC_BASE_URL): string | null {
  try {
    if (configured) {
      const url = new URL(configured);
      return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash ? configured : null;
    }
    return apiOrigin && new URL(apiOrigin).hostname === DEV_API_HOST ? DEV_DELETION_URL : null;
  } catch {
    return null;
  }
}
