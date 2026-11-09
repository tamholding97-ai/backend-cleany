-- Only for development: removes everything 001_base created
DROP TABLE IF EXISTS app_version_changes, app_versions, app_feedback, support_contact, help_articles, legal_acceptances,
  legal_documents, job_runs, audit_log, api_error_logs, attachments, notifications, notification_broadcasts,
  member_notification_settings, notification_types, member_usage_events, member_app_sessions, member_two_factor_backup_codes,
  member_password_resets, member_otps, member_devices, member_sign_ins, member_sessions, members, settings,
  admin_password_resets, role_permissions, permissions, user_two_factor_backup_codes, users, roles CASCADE;
DROP FUNCTION IF EXISTS set_updated_at();
