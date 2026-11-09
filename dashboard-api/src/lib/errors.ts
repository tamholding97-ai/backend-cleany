import { AppError, BaseErrors } from "@cleany/server/errors";

export { AppError };

// The shared errors (packages/server/src/errors.ts) and the Dashboard API's own
export const Errors = {
  ...BaseErrors,
  permissionDenied: () => new AppError("PERMISSION_DENIED", "You don't have permission to do this"),
  notAllowed: (message: string) => new AppError("ACTION_NOT_ALLOWED", message),
};
