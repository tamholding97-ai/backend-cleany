import { AppError, BaseErrors } from "@cleany/server/errors";

export { AppError };

// The shared errors (packages/server/src/errors.ts) and the Companies API's own. The texts the dashboard and
// the Team app show are in i18n/messages.ts, by code.
export const Errors = {
  ...BaseErrors,
  tooManyAttempts: () => new AppError("TOO_MANY_ATTEMPTS", "Too many attempts. Please wait a few minutes and try again."),
  invalidCredentials: () => new AppError("INVALID_CREDENTIALS", "Wrong email or password"),
  emailUnverified: () => new AppError("EMAIL_UNVERIFIED", "Confirm your email first: we sent you a new code"),
  badCode: () => new AppError("BAD_CODE", "That code isn't right"),
  codeExpired: () => new AppError("CODE_EXPIRED", "That code has expired: ask for a new one"),
  badLink: () => new AppError("BAD_LINK", "This link isn't valid any more"),
  weakPassword: (message = "Use 8 to 200 characters with a letter and a number") => new AppError("WEAK_PASSWORD", message),
  accountSuspended: () => new AppError("ACCOUNT_SUSPENDED", "This login is suspended", 401),
  sessionEnded: () => new AppError("SESSION_ENDED", "Signed out: sign in again", 401),
  ownerOnly: () => new AppError("OWNER_ONLY", "Only the company's owner can do this"),
  noShop: () => new AppError("NO_SHOP", "Your company doesn't run a shop on Cleany"),
  /** Mart step 5: the login's role can't make this call */
  notAllowed: () => new AppError("NOT_ALLOWED", "Your role in the company can't do this"),
  wrongPassword: () => new AppError("WRONG_PASSWORD", "The current password isn't right"),
};
