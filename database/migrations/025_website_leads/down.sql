DELETE FROM platform_settings WHERE key = 'website_leads';
DELETE FROM attachments WHERE owner_type = 'website_profile';
DROP TABLE website_visits;
DROP TABLE website_profiles;
DROP TABLE website_lead_notes;
DROP TABLE website_leads;
