-- Website -> Website content (dashboard): the team edits a draft (platform_settings 'website_draft': only what differs
-- from the design, see packages/rules/src/website-content.ts) and Publish makes it live: each publish is a row here,
-- the newest one is what cleany.qa shows (App API GET /api/v1/website/content); an older one can be brought back.
CREATE TABLE website_publishes (
  id            BIGSERIAL PRIMARY KEY,
  changes       JSONB NOT NULL,
  note          TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 200),
  published_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_website_publishes_at ON website_publishes (published_at DESC);

-- A partner logo uploaded for the website (attachments owner_type 'website_logo', purpose 'logo')
CREATE TABLE website_logos (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL DEFAULT '' CHECK (char_length(name) <= 80),
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
