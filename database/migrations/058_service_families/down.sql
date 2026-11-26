-- Back to families with a name only: their subtitles go, and their photos with them
UPDATE attachments SET status = 'removed' WHERE owner_type = 'service_family' AND status = 'active';
DROP TABLE IF EXISTS service_families;
