/**
 * An expected API error. Per the root README §25:
 *   400 -> every normal application error (validation, not found, conflicts, permissions…)
 *   401 -> authentication / access-token / refresh-token problems only
 * Clients branch on `code`, never on `message`.
 */
export class AppError extends Error {
  readonly code: string;
  readonly status: 400 | 401;

  constructor(code: string, message: string, status: 400 | 401 = 400) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

/** The errors every API has; each API's lib/errors.ts adds its own. */
export const BaseErrors = {
  validation: (message = "Invalid input") => new AppError("VALIDATION_ERROR", message),
  invalidRequest: (message = "Invalid request") => new AppError("INVALID_REQUEST", message),
  authRequired: () => new AppError("AUTH_REQUIRED", "Authentication required", 401),
  tokenInvalid: () => new AppError("TOKEN_INVALID", "Access token invalid", 401),
  tokenExpired: () => new AppError("TOKEN_EXPIRED", "Access token expired", 401),
};
