import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { isoDate, optionalQuery, queryWithDefault } from "@/utils/validation";

export const ERROR_SOURCES = ["mobile_api", "dashboard_api", "mobile_app"] as const;
export const ERROR_CATEGORIES = [
  "validation",
  "business",
  "not_found",
  "auth",
  "rate_limit",
  "outdated_app",
  "database",
  "external_service",
  "code_bug",
  "client_crash",
  "client_error",
  // A request slower than SLOW_REQUEST_MS (not an error: a warning that something is slow)
  "slow_request",
] as const;
export const ERROR_SEVERITIES = ["info", "warning", "error", "critical"] as const;
export const ERROR_LOG_SORTS = ["occurredAt", "severity", "source", "category", "code", "statusCode", "duration"] as const;

const text = optionalQuery(z.string().trim().max(200));

export const listErrorLogsQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 25),
  source: optionalQuery(z.enum(ERROR_SOURCES)),
  category: optionalQuery(z.enum(ERROR_CATEGORIES)),
  severity: optionalQuery(z.enum(ERROR_SEVERITIES)),
  code: text,
  // In the message, path, code or internal detail
  search: text,
  path: text,
  // The member (name, email or phone) or admin (name or email) it happened to
  who: text,
  platform: optionalQuery(z.enum(["android", "ios", "web"])),
  appVersion: optionalQuery(z.string().trim().max(20)),
  dateFrom: optionalQuery(isoDate),
  dateTo: optionalQuery(isoDate),
  sortBy: queryWithDefault(z.enum(ERROR_LOG_SORTS), "occurredAt"),
  sortDir: queryWithDefault(z.enum(["asc", "desc"]), "desc"),
  format: optionalQuery(z.enum(["json", "csv"])),
});

export type ListErrorLogsQuery = z.infer<typeof listErrorLogsQuery>;
