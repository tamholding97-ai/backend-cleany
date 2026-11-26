-- C108 (26 November 2026): a service family's subtitle (English and Arabic) and photo, set by Cleany's team in the
-- dashboard (Services & pricing -> Categories & services). The families themselves (their keys, names, how they're
-- priced) stay in the booking kit; this only adds what the app shows with them. The photo is an attachment
-- (owner_type service_family, purpose photo). Empty subtitle / no photo: the app shows the name only, as before.
CREATE TABLE service_families (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  subtitle_en TEXT NOT NULL DEFAULT '' CHECK (char_length(subtitle_en) <= 120),
  subtitle_ar TEXT NOT NULL DEFAULT '' CHECK (char_length(subtitle_ar) <= 120),
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER service_families_set_updated_at BEFORE UPDATE ON service_families FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO service_families (key) VALUES ('cleaning'), ('maintenance'), ('repair'), ('facility'), ('other')
ON CONFLICT (key) DO NOTHING;
