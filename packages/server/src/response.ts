import { NextResponse } from "next/server";

// The one response envelope for every endpoint (root README §25.8).

export function ok<T>(data: T, status: 200 | 201 = 200) {
  return NextResponse.json({ success: true, data }, { status });
}

/** Success that also carries a `code` and a `message` (e.g. TWO_FACTOR_REQUIRED, or "OK" on 2FA calls). */
export function okWith<T>(data: T, code: string, message: string) {
  return NextResponse.json({ success: true, data, message, code }, { status: 200 });
}

export function created<T>(data: T) {
  return ok(data, 201);
}

/** An error; `details`: extra facts for the client (e.g. STORE_NOT_READY's `missing`) */
export function fail(code: string, message: string, status: 400 | 401 | 404 | 500 = 400, details?: Record<string, unknown>) {
  return NextResponse.json({ success: false, message, code, ...(details ? { details } : {}) }, { status });
}
