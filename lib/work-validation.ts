import { ApiError } from "./access";
import { STATUSES } from "./tasks";
import type { Prisma } from "./generated/prisma/client";
export const ISSUE_TYPES = ["EPIC", "STORY", "BUG", "TASK", "SUBTASK"] as const;
export const PRIORITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export function text(value: unknown, name: string, max = 200, required = true) {
  if (typeof value !== "string" || (required && !value.trim()) || value.length > max) throw new ApiError(400, `${name} must be ${required ? "non-empty and " : ""}at most ${max} characters.`);
  return value.trim();
}
export function choice(value: unknown, values: readonly string[], name: string): string {
  if (typeof value !== "string" || !values.includes(value)) throw new ApiError(400, `Invalid ${name}.`);
  return value;
}
export function integer(value: unknown, name: string, max = 10000) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) throw new ApiError(400, `Invalid ${name}.`);
  return value;
}
export function date(value: unknown) {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) throw new ApiError(400, "Invalid date.");
  return new Date(value);
}
export function optionalId(value: unknown, name: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  return text(value, name);
}
export function labels(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 20) throw new ApiError(400, "Use at most 20 labels.");
  return [...new Set(value.map(v => text(v, "Label", 40)))];
}
export function preferences(value: unknown): Prisma.InputJsonObject {
  const object = (input: unknown, keys: string[]): Record<string, unknown> => {
    if (!input || typeof input !== "object" || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key))) throw new ApiError(400, "Invalid preferences.");
    return input as Record<string, unknown>;
  };
  const filters = (input: unknown) => {
    const row = object(input, ["q", "status", "type", "priority", "assigneeId", "sprintId", "label", "sort", "direction"]);
    for (const [key, entry] of Object.entries(row)) {
      text(entry, `Filter ${key}`, key === "label" ? 40 : 200, false);
      const choices = key === "status" ? ["", ...STATUSES] : key === "type" ? ["", ...ISSUE_TYPES] : key === "priority" ? ["", ...PRIORITIES] : key === "sort" ? ["position", "number", "title", "createdAt", "updatedAt", "dueDate"] : key === "direction" ? ["asc", "desc"] : null;
      if (choices) choice(entry, choices, `filter ${key}`);
    }
  };
  const row = object(value, ["filters", "savedFilters", "defaultView", "projectId"]);
  if (JSON.stringify(row).length > 20000) throw new ApiError(400, "Invalid preferences.");
  if (row.filters !== undefined) filters(row.filters);
  if (row.defaultView !== undefined) choice(row.defaultView, ["Summary", "Board", "Backlog", "Issues", "Reports", "People", "Settings", "Notifications"], "default view");
  if (row.projectId !== undefined) text(row.projectId, "Project", 200, false);
  if (row.savedFilters !== undefined) {
    if (!Array.isArray(row.savedFilters) || row.savedFilters.length > 50) throw new ApiError(400, "Invalid saved filters.");
    for (const entry of row.savedFilters) {
      const saved = object(entry, ["name", "filters"]);
      text(saved.name, "Filter name", 80);
      filters(saved.filters);
    }
  }
  return row as Prisma.InputJsonObject;
}
