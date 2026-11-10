-- The partner program's settings (Partners -> Applications -> Settings): who at Cleany gets an email when a
-- company applies, replies, signs its agreement, sends its profile or a bank transfer. The agreement's default
-- terms are in the `fees` setting (seeds/005). Safe to run again: a value changed in the dashboard is kept.
INSERT INTO platform_settings (key, value) VALUES
  ('partners', '{"notify_emails": ["partners@cleany.qa"]}'::jsonb)
ON CONFLICT (key) DO NOTHING;
