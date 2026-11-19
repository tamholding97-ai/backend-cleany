-- App versions per app: the customer app (App API) and the Team app for partner companies (Companies API).
-- Super Admin -> App versions sets both; each API's GET /app/version reads its own.
ALTER TABLE app_versions ADD COLUMN app TEXT NOT NULL DEFAULT 'customer' CHECK (app IN ('customer', 'partner'));
ALTER TABLE app_versions DROP CONSTRAINT app_versions_pkey;
ALTER TABLE app_versions ADD PRIMARY KEY (app, platform);
ALTER TABLE app_version_changes ADD COLUMN app TEXT NOT NULL DEFAULT 'customer' CHECK (app IN ('customer', 'partner'));
DROP INDEX idx_app_version_changes_platform;
CREATE INDEX idx_app_version_changes_app ON app_version_changes (app, platform, changed_at DESC);

-- The Team app's versions and store pages (the app team, 19 November)
INSERT INTO app_versions (app, platform, min_version, latest_version, store_url, updated_at) VALUES
  ('partner', 'android', '1.0.0', '1.0.1', 'https://play.google.com/store/apps/details?id=com.sayndtech.cleanypartner', now()),
  ('partner', 'ios', '1.0.0', '1.0.1', 'https://apps.apple.com/app/id6835187667', now());

-- The customer app: 1.0.6 isn't in the stores yet, so a saved minimum of 1.0.6 goes back to 1.0.4 (latest stays),
-- and the store pages are added. A platform never saved keeps the server settings (and a fresh database stays open).
UPDATE app_versions SET
  min_version = CASE WHEN min_version = '1.0.6' THEN '1.0.4' ELSE min_version END,
  store_url   = COALESCE(store_url, CASE platform WHEN 'android' THEN 'https://play.google.com/store/apps/details?id=com.sayndtech.cleany'
                                                  ELSE 'https://apps.apple.com/app/id6825769650' END),
  updated_by  = NULL,
  updated_at  = now()
WHERE app = 'customer' AND updated_at IS NOT NULL;

-- Kept in the changes list (by: none, this update)
INSERT INTO app_version_changes (app, platform, min_version, latest_version, store_url, message_en, message_ar)
SELECT app, platform, min_version, latest_version, store_url, message_en, message_ar FROM app_versions
WHERE app = 'partner' OR updated_at > now() - interval '1 minute';
