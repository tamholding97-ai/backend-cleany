-- The apps' requests, step 2, part 3 (14 November 2026): the Team app's employees get their own notices (a job given
-- to them or taken off them, moved or cancelled, a site visit, the customer's answer to their quotation) and register
-- their installs for push, like the company's logins (company_user_devices).

CREATE TABLE staff_notices (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id    UUID NOT NULL REFERENCES company_staff(id) ON DELETE CASCADE,
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  title_en    TEXT NOT NULL CHECK (char_length(title_en) <= 200),
  title_ar    TEXT NOT NULL CHECK (char_length(title_ar) <= 200),
  body_en     TEXT NOT NULL CHECK (char_length(body_en) <= 1000),
  body_ar     TEXT NOT NULL CHECK (char_length(body_ar) <= 1000),
  data        JSONB NOT NULL DEFAULT '{}',
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_staff_notices_staff ON staff_notices (staff_id, created_at DESC);
CREATE INDEX idx_staff_notices_unread ON staff_notices (staff_id) WHERE read_at IS NULL;

CREATE TABLE staff_devices (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id              UUID NOT NULL REFERENCES company_staff(id) ON DELETE CASCADE,
  device_id             TEXT NOT NULL CHECK (char_length(device_id) BETWEEN 1 AND 200),
  platform              TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  app_version           TEXT,
  locale                TEXT CHECK (locale IN ('en', 'ar')),
  fcm_token             TEXT,
  fcm_token_updated_at  TIMESTAMPTZ,
  is_active             BOOLEAN NOT NULL DEFAULT true,
  last_seen_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (staff_id, device_id)
);
CREATE INDEX idx_staff_devices_token ON staff_devices (fcm_token) WHERE fcm_token IS NOT NULL;
