-- Website -> Inquiries & leads and Visitors (dashboard).
-- A lead: a message from the website's contact form (inquiry) or a company profile download (the visitor leaves a
-- name and contact first), with the campaign it came from (utm_*), its status and the team's notes.
CREATE TABLE website_leads (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind          TEXT NOT NULL CHECK (kind IN ('inquiry', 'profile')),
  name          TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  email         TEXT NOT NULL DEFAULT '' CHECK (char_length(email) <= 254),
  phone         TEXT NOT NULL DEFAULT '' CHECK (char_length(phone) <= 30),
  company       TEXT NOT NULL DEFAULT '' CHECK (char_length(company) <= 120),
  message       TEXT NOT NULL DEFAULT '' CHECK (char_length(message) <= 3000),
  -- the website's language; for a profile download, the profile's language too
  lang          TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar')),
  status        TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'closed')),
  utm_source    TEXT NOT NULL DEFAULT '' CHECK (char_length(utm_source) <= 100),
  utm_medium    TEXT NOT NULL DEFAULT '' CHECK (char_length(utm_medium) <= 100),
  utm_campaign  TEXT NOT NULL DEFAULT '' CHECK (char_length(utm_campaign) <= 100),
  referrer      TEXT NOT NULL DEFAULT '' CHECK (char_length(referrer) <= 200),
  page          TEXT NOT NULL DEFAULT '' CHECK (char_length(page) <= 200),
  handled_by    UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  CHECK (email <> '' OR phone <> '')
);
CREATE INDEX idx_website_leads_list ON website_leads (created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_website_leads_status ON website_leads (status, created_at DESC) WHERE deleted_at IS NULL;

-- The team's notes on a lead, and its status changes
CREATE TABLE website_lead_notes (
  id          BIGSERIAL PRIMARY KEY,
  lead_id     UUID NOT NULL REFERENCES website_leads(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'status')),
  body        TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_website_lead_notes ON website_lead_notes (lead_id, created_at);

-- The company profile PDFs (attachments owner_type 'website_profile', purpose 'pdf'): one row per language
CREATE TABLE website_profiles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lang        TEXT NOT NULL UNIQUE CHECK (lang IN ('en', 'ar')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO website_profiles (lang) VALUES ('en'), ('ar');

-- Page views, counted without cookies: `visitor` is a hash of the address, the browser and the day (with a secret),
-- so a visitor is counted once a day and can't be followed from one day to the next; the address isn't kept.
CREATE TABLE website_visits (
  id            BIGSERIAL PRIMARY KEY,
  day           DATE NOT NULL,
  visitor       TEXT NOT NULL CHECK (char_length(visitor) <= 64),
  path          TEXT NOT NULL CHECK (char_length(path) <= 200),
  lang          TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar')),
  device        TEXT NOT NULL DEFAULT 'desktop' CHECK (device IN ('mobile', 'tablet', 'desktop')),
  referrer      TEXT NOT NULL DEFAULT '' CHECK (char_length(referrer) <= 100),
  utm_source    TEXT NOT NULL DEFAULT '' CHECK (char_length(utm_source) <= 100),
  utm_campaign  TEXT NOT NULL DEFAULT '' CHECK (char_length(utm_campaign) <= 100),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_website_visits_day ON website_visits (day);

-- Alerts and office connections: platform_settings 'website_leads' { alertEmails: [..], officeIps: [{ ip, label }] }
INSERT INTO platform_settings (key, value) VALUES ('website_leads', '{"alertEmails": [], "officeIps": []}'::jsonb)
ON CONFLICT (key) DO NOTHING;
