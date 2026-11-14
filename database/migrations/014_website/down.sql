DELETE FROM attachments WHERE owner_type = 'website_logo';
DROP TABLE website_logos;
DROP TABLE website_publishes;
DELETE FROM platform_settings WHERE key = 'website_draft';
