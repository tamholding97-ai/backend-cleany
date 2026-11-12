-- The customer app's Offers & news (behind the bell): offers, news and tips Cleany's team writes in English and
-- Arabic, with a picture (attachments, owner_type 'app_update'), an optional link (a category, a company or a web
-- address), shown from `starts_at` until `ends_at` once published. Each customer's unseen count comes from when
-- they last opened the feed.
CREATE TABLE app_updates (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        TEXT NOT NULL CHECK (kind IN ('offer', 'news', 'tip')),
  title_en    TEXT NOT NULL CHECK (char_length(btrim(title_en)) BETWEEN 1 AND 120),
  title_ar    TEXT NOT NULL DEFAULT '' CHECK (char_length(title_ar) <= 120),
  body_en     TEXT NOT NULL DEFAULT '' CHECK (char_length(body_en) <= 2000),
  body_ar     TEXT NOT NULL DEFAULT '' CHECK (char_length(body_ar) <= 2000),
  link_kind   TEXT NOT NULL DEFAULT 'none' CHECK (link_kind IN ('none', 'category', 'company', 'url')),
  link_value  TEXT CHECK (char_length(link_value) <= 500),
  starts_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at     TIMESTAMPTZ CHECK (ends_at IS NULL OR ends_at > starts_at),
  status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  pinned      BOOLEAN NOT NULL DEFAULT false,
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ,
  CHECK ((link_kind = 'none') = (link_value IS NULL))
);
CREATE INDEX idx_app_updates_live ON app_updates (starts_at DESC) WHERE status = 'published' AND deleted_at IS NULL;
CREATE TRIGGER app_updates_set_updated_at BEFORE UPDATE ON app_updates FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- When the customer last opened Offers & news (the bell's unseen count)
ALTER TABLE members ADD COLUMN updates_seen_at TIMESTAMPTZ;
