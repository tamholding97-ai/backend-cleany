// The private files a company sends (a transfer slip): PDF, JPG, PNG or WebP, 10 MB each (the Companies API checks
// them by their content). Companies send their application's documents on the website's partner page.
export const DOCUMENT_ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
