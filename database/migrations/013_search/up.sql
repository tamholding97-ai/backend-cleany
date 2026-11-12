-- Search in the customer app (GET /api/v1/search…): every search made (a customer's, or a guest's by device) for
-- Recent searches, Trending and the dashboard's "searched but found nothing"; what each one opened lately (Recently
-- viewed: a company, a service category or a shop product). The popular searches the Search screen suggests are
-- platform_settings 'search', set in the dashboard (Customer app -> Search).

CREATE TABLE search_queries (
  id          BIGSERIAL PRIMARY KEY,
  member_id   UUID REFERENCES members(id) ON DELETE CASCADE,
  device_id   TEXT CHECK (char_length(device_id) <= 200),
  query       TEXT NOT NULL CHECK (char_length(query) BETWEEN 1 AND 100),
  -- lower case, spaces squeezed, Arabic letter forms joined (أ إ آ -> ا, ة -> ه, ى -> ي): what's counted together
  normalized  TEXT NOT NULL,
  lang        TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar')),
  results     INT NOT NULL DEFAULT 0,
  -- taken out of the person's Recent searches (still counted for Trending)
  hidden      BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (member_id IS NOT NULL OR device_id IS NOT NULL)
);
CREATE INDEX idx_search_queries_member ON search_queries (member_id, created_at DESC) WHERE member_id IS NOT NULL;
CREATE INDEX idx_search_queries_device ON search_queries (device_id, created_at DESC) WHERE member_id IS NULL;
CREATE INDEX idx_search_queries_recent ON search_queries (created_at DESC, normalized);

CREATE TABLE recently_viewed (
  id          BIGSERIAL PRIMARY KEY,
  member_id   UUID REFERENCES members(id) ON DELETE CASCADE,
  device_id   TEXT CHECK (char_length(device_id) <= 200),
  kind        TEXT NOT NULL CHECK (kind IN ('company', 'category', 'product')),
  ref         TEXT NOT NULL CHECK (char_length(ref) <= 100),
  viewed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (member_id IS NOT NULL OR device_id IS NOT NULL)
);
CREATE UNIQUE INDEX recently_viewed_member ON recently_viewed (member_id, kind, ref) WHERE member_id IS NOT NULL;
CREATE UNIQUE INDEX recently_viewed_device ON recently_viewed (device_id, kind, ref) WHERE member_id IS NULL;

INSERT INTO platform_settings (key, value) VALUES
  ('search', '{"popular":[{"en":"Deep cleaning","ar":"تنظيف عميق"},{"en":"AC cleaning","ar":"تنظيف المكيفات"},{"en":"Pest control","ar":"مكافحة الحشرات"},{"en":"Sofa cleaning","ar":"تنظيف الكنب"},{"en":"Move-in cleaning","ar":"تنظيف قبل السكن"},{"en":"Oud","ar":"عود"}]}'::jsonb)
ON CONFLICT (key) DO NOTHING;
