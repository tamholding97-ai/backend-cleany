ALTER TABLE members DROP COLUMN updates_seen_at;
UPDATE attachments SET status = 'removed' WHERE owner_type = 'app_update';
DROP TABLE app_updates;
