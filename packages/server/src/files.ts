// Documents uploaded by companies (CR certificates, licences, transfer slips) are kept as they are, so their
// type is read from their first bytes, never from their name or the browser's word for it. Only these four are
// accepted; anything else (HTML, SVG, office files…) is refused, so a stored file can never run in a browser.

export type DocumentType = "pdf" | "jpg" | "png" | "webp";

export const DOCUMENT_MIME: Record<DocumentType, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** The file's real type from its first bytes, or null */
export function sniffDocument(body: Buffer): DocumentType | null {
  if (body.length < 12) return null;
  if (body.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return "jpg";
  if (body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (body.subarray(0, 4).toString("latin1") === "RIFF" && body.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

/** The file type for a stored document (`attachments.mime_type`), from its ending when it is one of ours */
export const mimeOfKey = (key: string) => {
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  return (DOCUMENT_MIME as Record<string, string>)[ext === "jpeg" ? "jpg" : ext] ?? "application/octet-stream";
};

/**
 * The headers for sending a private file to the dashboard (it opens it in a viewer or downloads it): never
 * cached, never sniffed, and a name the browser can save it as.
 */
export function privateFileHeaders(mimeType: string, name: string, size: number) {
  // ASCII for old browsers, the real name (Arabic included) for the others
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "file";
  return {
    "Content-Type": mimeType,
    "Content-Length": String(size),
    "Content-Disposition": `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
  };
}
