import type { ClientListFilters, ClientRelationship } from "@/interfaces/client.interface";
import { listMyClients } from "@/services/clientService";
import { clientsFileName, toClientsCsv } from "@/utility/clientExport";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

const PAGE_SIZE = 100;
const MAX_PAGES = 50;

/** Every client matching the filters, page by page (up to 5,000). */
export async function fetchAllClients(filters: ClientListFilters): Promise<ClientRelationship[]> {
  const all: ClientRelationship[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const response = await listMyClients(filters, page, PAGE_SIZE);
    all.push(...(response.data?.items ?? []));
    if (!response.data?.hasMore) break;
  }
  return all;
}

/**
 * Exports the client list as a CSV and opens the share sheet (save to Files, email, Drive...).
 * The temporary copy is deleted afterwards. Returns how many clients were exported.
 */
export async function exportClients(filters: ClientListFilters): Promise<number> {
  if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing files isn't available on this device.");
  const clients = await fetchAllClients(filters);
  const name = clientsFileName();
  const file = new File(Paths.cache, name);
  try {
    if (file.exists) file.delete();
    file.create();
    file.write(toClientsCsv(clients));
    await Sharing.shareAsync(file.uri, { mimeType: "text/csv", UTI: "public.comma-separated-values-text", dialogTitle: name });
  } finally {
    try { if (file.exists) file.delete(); } catch { /* best effort */ }
  }
  return clients.length;
}
