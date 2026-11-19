DELETE FROM app_version_changes WHERE app = 'partner';
DELETE FROM app_versions WHERE app = 'partner';
DROP INDEX idx_app_version_changes_app;
ALTER TABLE app_version_changes DROP COLUMN app;
CREATE INDEX idx_app_version_changes_platform ON app_version_changes (platform, changed_at DESC);
ALTER TABLE app_versions DROP CONSTRAINT app_versions_pkey;
ALTER TABLE app_versions ADD PRIMARY KEY (platform);
ALTER TABLE app_versions DROP COLUMN app;
