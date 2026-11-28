import type { ClientRelationship } from "@/interfaces/client.interface";

const COLUMNS: [string, (client: ClientRelationship) => string | number][] = [
  ["Client name", (client) => client.clientName],
  ["Membership ID", (client) => client.clientMembershipId],
  ["Mobile", (client) => client.clientMobilePhone],
  ["Business", (client) => client.businessName],
  ["First accepted", (client) => dateOnly(client.firstAcceptedAtUtc)],
  ["Last accepted", (client) => dateOnly(client.lastAcceptedAtUtc)],
  ["Accepted inspections", (client) => client.acceptedInspectionCount],
  ["Completed inspections", (client) => client.completedInspectionCount],
  ["Account", (client) => (client.clientAccountDeactivated ? "Deactivated" : "Active")],
  ["Hidden in app", (client) => (client.isHidden ? "Yes" : "No")],
];

const dateOnly = (value: string | null | undefined) => (value ? value.slice(0, 10) : "");

/**
 * One CSV cell. Quotes when needed, and neutralises text a spreadsheet would run as a formula
 * (a cell starting with = + - @ tab or return), since names and phones come from other members.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value == null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The client list as CSV with a header row; CRLF line ends and a BOM so Excel reads UTF-8. */
export function toClientsCsv(clients: readonly ClientRelationship[]): string {
  const rows = [COLUMNS.map(([header]) => csvCell(header)), ...clients.map((client) => COLUMNS.map(([, read]) => csvCell(read(client))))];
  return `﻿${rows.map((row) => row.join(",")).join("\r\n")}\r\n`;
}

/** "my-clients-2026-11-27.csv" */
export const clientsFileName = (now = new Date()) => `my-clients-${now.toISOString().slice(0, 10)}.csv`;
