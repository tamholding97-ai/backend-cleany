import { AppError, BaseErrors } from "@cleany/server/errors";

export { AppError };

// The shared errors (packages/server/src/errors.ts) and the Mobile API's own
export const Errors = {
  ...BaseErrors,
  tooManyAttempts: () => new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Please wait a few minutes and try again."),
};
