-- The apps' requests, the customer app's account and start-up (14 November 2026; docs/mobile/REQUESTS.md 2.2 and 2.3):
-- the signed-in devices list (each sign-in's platform, app version and model, and when it was last seen; a device
-- signed out from another one), and the areas' map outlines (the Qatar zones each covers and its GeoJSON boundary).

ALTER TABLE member_sessions
  ADD COLUMN platform      TEXT CHECK (platform IN ('android', 'ios')),
  ADD COLUMN app_version   TEXT CHECK (char_length(app_version) <= 50),
  ADD COLUMN device_model  TEXT CHECK (char_length(device_model) <= 100),
  ADD COLUMN last_seen_at  TIMESTAMPTZ;
ALTER TABLE member_sessions DROP CONSTRAINT IF EXISTS member_sessions_revoked_reason_check;
ALTER TABLE member_sessions ADD CONSTRAINT member_sessions_revoked_reason_check
  CHECK (revoked_reason IN ('rotated', 'logout', 'password_changed', 'reuse_detected', 'account_blocked', 'account_closed', 'signed_out'));

ALTER TABLE service_areas
  ADD COLUMN zones     INTEGER[] NOT NULL DEFAULT '{}',
  -- GeoJSON Polygon or MultiPolygon, [longitude, latitude] (dashboard → Areas & hours)
  ADD COLUMN boundary  JSONB;
