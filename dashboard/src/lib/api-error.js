/**
 * Error thrown by apiFetch for any `{ success: false }` response.
 * UI logic must branch on `code` (and `status`), never on `message`.
 */
export class ApiError extends Error {
  constructor({ code = "UNKNOWN_ERROR", message = "Unknown error", status = 400 } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export function isApiError(error, code) {
  return error instanceof ApiError && (code ? error.code === code : true);
}
