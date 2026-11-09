-- Cleany's core: what every section builds on. The catalogue (service categories, types and areas),
-- companies (Cleany itself and the partner companies) with their logins, team members and services, the
-- customers' addresses, bookings (lines, timeline, quotations, site visits, team, payments, cancellation
-- requests, reviews), the companies' wallet ledger and the platform's settings.
--
-- The lists in the CHECKs are the ones in packages/rules/src/statuses.ts. Money is QAR, NUMERIC(12,2).
-- Each later section adds its own migration (partner applications and agreements, support requests, the
-- shop, website content…).

-- ---------------------------------------------------------------- settings (key → JSON)

-- Everything Cleany's team can change that isn't a list of its own: booking rules, wallet, order fees,
-- the app's Home and pop-up, the shop. The defaults are in seeds/005_cleany_catalogue.sql.
CREATE TABLE platform_settings (
  key         TEXT PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]{1,59}$'),
  value       JSONB NOT NULL,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER platform_settings_set_updated_at BEFORE UPDATE ON platform_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- the catalogue

-- The booking form's categories (residential_cleaning…); a photo is an attachment (service_category, photo)
CREATE TABLE service_categories (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key             TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  family          TEXT NOT NULL CHECK (family IN ('cleaning', 'maintenance', 'repair', 'facility', 'other')),
  name_en         TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 80),
  name_ar         TEXT NOT NULL CHECK (char_length(btrim(name_ar)) BETWEEN 1 AND 80),
  description_en  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 300),
  description_ar  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 300),
  icon            TEXT NOT NULL DEFAULT '' CHECK (char_length(icon) <= 40),
  -- estimate: Cleany shows a price as the customer goes · quote: priced by quotation
  pricing         TEXT NOT NULL CHECK (pricing IN ('estimate', 'quote')),
  is_active       BOOLEAN NOT NULL DEFAULT true,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER service_categories_set_updated_at BEFORE UPDATE ON service_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The types inside a category (res_regular…). Estimated types carry Cleany's estimate rules: QAR per
-- worker-hour, minimum hours, worker-hours per base / room / bathroom, and m² per worker-hour.
CREATE TABLE service_types (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id     UUID NOT NULL REFERENCES service_categories(id) ON DELETE RESTRICT,
  key             TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  name_en         TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 100),
  name_ar         TEXT NOT NULL CHECK (char_length(btrim(name_ar)) BETWEEN 1 AND 100),
  description_en  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 500),
  description_ar  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 500),
  pricing         TEXT NOT NULL CHECK (pricing IN ('estimate', 'quote')),
  rate            NUMERIC(10,2) CHECK (rate >= 0),
  min_hours       NUMERIC(5,2) CHECK (min_hours > 0),
  base_hours      NUMERIC(5,2) CHECK (base_hours >= 0),
  room_hours      NUMERIC(5,2) CHECK (room_hours >= 0),
  bath_hours      NUMERIC(5,2) CHECK (bath_hours >= 0),
  -- 0: the size isn't used for this type
  sqm_per_hour    NUMERIC(8,2) CHECK (sqm_per_hour >= 0),
  is_active       BOOLEAN NOT NULL DEFAULT true,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  updated_by      UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (pricing = 'quote' OR (rate IS NOT NULL AND min_hours IS NOT NULL))
);
CREATE INDEX idx_service_types_category ON service_types (category_id, sort_order);
CREATE TRIGGER service_types_set_updated_at BEFORE UPDATE ON service_types FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Where Cleany and the partners work (lusail, the_pearl…)
CREATE TABLE service_areas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  key         TEXT NOT NULL UNIQUE CHECK (key ~ '^[a-z][a-z0-9_]{1,59}$'),
  name_en     TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 80),
  name_ar     TEXT NOT NULL CHECK (char_length(btrim(name_ar)) BETWEEN 1 AND 80),
  is_active   BOOLEAN NOT NULL DEFAULT true,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  updated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER service_areas_set_updated_at BEFORE UPDATE ON service_areas FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- companies

-- Cleany itself (kind = cleany: its own team, no wallet or order fees) and the partner companies.
-- Logo and cover are attachments (company, logo / cover). A company row exists from the moment its first
-- login confirms its email (partner_status draft); the application fills it in.
CREATE TABLE companies (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind               TEXT NOT NULL DEFAULT 'partner' CHECK (kind IN ('cleany', 'partner')),
  -- CP-2026-0001 (Cleany: CLEANY)
  ref                TEXT NOT NULL UNIQUE,
  legal_name         TEXT NOT NULL DEFAULT '' CHECK (char_length(legal_name) <= 160),
  name_en            TEXT NOT NULL DEFAULT '' CHECK (char_length(name_en) <= 120),
  name_ar            TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 120),
  tagline_en         TEXT NOT NULL DEFAULT '' CHECK (char_length(tagline_en) <= 160),
  tagline_ar         TEXT NOT NULL DEFAULT '' CHECK (char_length(tagline_ar) <= 160),
  about_en           TEXT NOT NULL DEFAULT '' CHECK (char_length(about_en) <= 2000),
  about_ar           TEXT NOT NULL DEFAULT '' CHECK (char_length(about_ar) <= 2000),
  cr_number          TEXT CHECK (char_length(cr_number) <= 40),
  company_type       TEXT CHECK (char_length(company_type) <= 40),
  address            TEXT NOT NULL DEFAULT '' CHECK (char_length(address) <= 300),
  city               TEXT NOT NULL DEFAULT '' CHECK (char_length(city) <= 60),
  contact_name       TEXT NOT NULL DEFAULT '' CHECK (char_length(contact_name) <= 100),
  contact_phone      TEXT NOT NULL DEFAULT '' CHECK (char_length(contact_phone) <= 30),
  contact_email      TEXT NOT NULL DEFAULT '' CHECK (char_length(contact_email) <= 200),
  website            TEXT NOT NULL DEFAULT '' CHECK (char_length(website) <= 200),
  color              TEXT CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  -- service_categories.key and service_areas.key it works in
  categories         TEXT[] NOT NULL DEFAULT '{}',
  areas              TEXT[] NOT NULL DEFAULT '{}',
  -- { "days": "sat_thu", "from": "08:00", "to": "20:00" }
  hours              JSONB NOT NULL DEFAULT '{}',
  emergency          TEXT CHECK (emergency IN ('24_7', 'limited', 'no')),
  -- The partner program (partner kit), from the application to a published partner
  partner_status     TEXT NOT NULL DEFAULT 'draft' CHECK (partner_status IN ('draft', 'submitted', 'under_review', 'info_required', 'approved',
                       'contract_sent', 'contract_submitted', 'contract_review', 'corrections_required', 'contract_verified',
                       'profile_creation', 'profile_review', 'active', 'declined')),
  partner_status_at  TIMESTAMPTZ,
  -- The account: pending until Cleany activates it (documents, agreement, funds, then a person at Cleany)
  account_status     TEXT NOT NULL DEFAULT 'pending' CHECK (account_status IN ('pending', 'active', 'suspended')),
  activated_at       TIMESTAMPTZ,
  activated_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  suspended_at       TIMESTAMPTZ,
  suspend_reason     TEXT CHECK (char_length(suspend_reason) <= 500),
  -- The agreement's terms in force: the order fee, and how many days after an online payment it's paid out
  commission_pct     NUMERIC(5,2) NOT NULL DEFAULT 15 CHECK (commission_pct BETWEEN 0 AND 100),
  settlement_days    INTEGER NOT NULL DEFAULT 14 CHECK (settlement_days BETWEEN 0 AND 365),
  -- The public profile in the app: reviewed and published by Cleany
  profile_status     TEXT NOT NULL DEFAULT 'draft' CHECK (profile_status IN ('draft', 'in_review', 'published', 'changes_in_review')),
  published_at       TIMESTAMPTZ,
  -- Kept equal to the wallet's balance by wallet_tx's trigger (the ledger is the truth)
  wallet_balance     NUMERIC(12,2) NOT NULL DEFAULT 0,
  lang               TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar')),
  -- cleany · website (applied on cleany.qa) · team_app (signed up in the Team app or the dashboard's company pages) · dashboard
  source             TEXT NOT NULL DEFAULT 'team_app' CHECK (source IN ('cleany', 'website', 'team_app', 'dashboard')),
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at         TIMESTAMPTZ
);
CREATE UNIQUE INDEX companies_one_cleany ON companies (kind) WHERE kind = 'cleany';
CREATE UNIQUE INDEX companies_cr_unique ON companies (lower(cr_number)) WHERE cr_number IS NOT NULL AND cr_number <> '' AND deleted_at IS NULL;
CREATE INDEX idx_companies_status ON companies (partner_status, account_status) WHERE deleted_at IS NULL;
CREATE INDEX idx_companies_contact_email ON companies (lower(contact_email)) WHERE contact_email <> '';
CREATE TRIGGER companies_set_updated_at BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE SEQUENCE company_ref_seq START 1;

-- A company's logins (the dashboard's company pages and the Team app): owner or manager. One email, one login.
CREATE TABLE company_users (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id           UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  email                TEXT NOT NULL CHECK (email ~* '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  name                 TEXT NOT NULL DEFAULT '' CHECK (char_length(name) <= 100),
  phone                TEXT CHECK (char_length(phone) <= 30),
  role                 TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'manager')),
  -- invited: the link is out, no password yet · active · suspended (by the owner or Cleany) · removed
  status               TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended', 'removed')),
  password_hash        TEXT,
  password_changed_at  TIMESTAMPTZ,
  email_verified_at    TIMESTAMPTZ,
  -- wrong passwords in a row; the login pauses for 15 minutes after 8
  failed_logins        INTEGER NOT NULL DEFAULT 0,
  locked_until         TIMESTAMPTZ,
  last_login_at        TIMESTAMPTZ,
  last_active_at       TIMESTAMPTZ,
  lang                 TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar')),
  invited_by           UUID REFERENCES company_users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX company_users_email_unique ON company_users (lower(email)) WHERE status <> 'removed';
CREATE INDEX idx_company_users_company ON company_users (company_id) WHERE status <> 'removed';
CREATE TRIGGER company_users_set_updated_at BEFORE UPDATE ON company_users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Sign-ups waiting for their email code. Only the device that started a sign-up can finish it (its handle);
-- a new sign-up for the same email replaces the earlier one. The login is created when the code is right.
CREATE TABLE company_signups (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  lang           TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar')),
  handle_hash    TEXT NOT NULL UNIQUE,
  code_hash      TEXT NOT NULL,
  attempts       INTEGER NOT NULL DEFAULT 0,
  sends          INTEGER NOT NULL DEFAULT 1,
  expires_at     TIMESTAMPTZ NOT NULL,
  verified_at    TIMESTAMPTZ,
  superseded_at  TIMESTAMPTZ,
  requested_ip   TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_company_signups_email ON company_signups (lower(email), created_at DESC);

-- Refresh-token sessions: one family per sign-in, a new row on every refresh (rotation, reuse detection)
CREATE TABLE company_user_sessions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_user_id UUID NOT NULL REFERENCES company_users(id) ON DELETE RESTRICT,
  family_id       UUID NOT NULL,
  token_hash      TEXT NOT NULL UNIQUE,
  client          TEXT NOT NULL DEFAULT 'web' CHECK (client IN ('web', 'app')),
  device_id       TEXT,
  expires_at      TIMESTAMPTZ NOT NULL,
  last_used_at    TIMESTAMPTZ,
  revoked_at      TIMESTAMPTZ,
  revoked_reason  TEXT CHECK (revoked_reason IN ('rotated', 'logout', 'logout_all', 'password_changed', 'reuse_detected', 'account_blocked')),
  replaced_by     UUID REFERENCES company_user_sessions(id),
  ip              TEXT,
  user_agent      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_company_user_sessions_user ON company_user_sessions (company_user_id) WHERE revoked_at IS NULL;
CREATE INDEX idx_company_user_sessions_family ON company_user_sessions (family_id);

-- Links sent by email: a new password (reset, 3 days, once) or an invitation from the owner
CREATE TABLE company_user_tokens (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_user_id  UUID NOT NULL REFERENCES company_users(id) ON DELETE RESTRICT,
  kind             TEXT NOT NULL CHECK (kind IN ('reset', 'invite')),
  token_hash       TEXT NOT NULL UNIQUE,
  expires_at       TIMESTAMPTZ NOT NULL,
  used_at          TIMESTAMPTZ,
  superseded_at    TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_company_user_tokens_user ON company_user_tokens (company_user_id, kind, created_at DESC);

-- The Team app's installs, for push notifications (FCM)
CREATE TABLE company_user_devices (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_user_id       UUID NOT NULL REFERENCES company_users(id) ON DELETE RESTRICT,
  device_id             TEXT NOT NULL CHECK (char_length(device_id) BETWEEN 1 AND 200),
  platform              TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  app_version           TEXT,
  locale                TEXT CHECK (locale IN ('en', 'ar')),
  fcm_token             TEXT,
  fcm_token_updated_at  TIMESTAMPTZ,
  is_active             BOOLEAN NOT NULL DEFAULT true,
  last_seen_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_user_id, device_id)
);
CREATE UNIQUE INDEX company_user_devices_fcm_token_active ON company_user_devices (fcm_token) WHERE is_active AND fcm_token IS NOT NULL;
CREATE TRIGGER company_user_devices_set_updated_at BEFORE UPDATE ON company_user_devices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The company's inbox (the bell): wallet events, orders, account changes, in the company's language
CREATE TABLE company_notices (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  kind        TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  title_en    TEXT NOT NULL,
  title_ar    TEXT NOT NULL,
  body_en     TEXT NOT NULL DEFAULT '',
  body_ar     TEXT NOT NULL DEFAULT '',
  data        JSONB NOT NULL DEFAULT '{}',
  read_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_company_notices_company ON company_notices (company_id, created_at DESC);
CREATE INDEX idx_company_notices_unread ON company_notices (company_id) WHERE read_at IS NULL;

-- Team members: the cleaners and technicians a company (Cleany included) assigns to jobs. No login.
-- Photo: an attachment (company_staff, photo).
CREATE TABLE company_staff (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id  UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  name        TEXT NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 100),
  name_ar     TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 100),
  phone       TEXT CHECK (char_length(phone) <= 30),
  job_title   TEXT NOT NULL DEFAULT '' CHECK (char_length(job_title) <= 80),
  -- service_types.key they're trained for (every service in a visit needs a trained team)
  skills      TEXT[] NOT NULL DEFAULT '{}',
  -- { "days": ["sat", "sun", …], "from": "08:00", "to": "17:00" }
  shift       JSONB NOT NULL DEFAULT '{}',
  days_off    DATE[] NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'removed')),
  notes       TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_company_staff_company ON company_staff (company_id) WHERE status = 'active';
CREATE TRIGGER company_staff_set_updated_at BEFORE UPDATE ON company_staff FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- A partner's services and prices, as customers see them on its page. Photo: an attachment (company_service, photo).
CREATE TABLE company_services (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id      UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  category_key    TEXT NOT NULL REFERENCES service_categories(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  -- the booking form's type it is booked as, when there is one
  type_key        TEXT REFERENCES service_types(key) ON UPDATE CASCADE ON DELETE SET NULL,
  name_en         TEXT NOT NULL CHECK (char_length(btrim(name_en)) BETWEEN 1 AND 100),
  name_ar         TEXT NOT NULL DEFAULT '' CHECK (char_length(name_ar) <= 100),
  description_en  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_en) <= 1000),
  description_ar  TEXT NOT NULL DEFAULT '' CHECK (char_length(description_ar) <= 1000),
  -- hourly (QAR per worker-hour) · fixed · from (a starting price) · quote (free inspection, then a quotation)
  price_type      TEXT NOT NULL CHECK (price_type IN ('hourly', 'fixed', 'from', 'quote')),
  price           NUMERIC(10,2) CHECK (price >= 0),
  min_hours       NUMERIC(5,2) CHECK (min_hours > 0),
  is_active       BOOLEAN NOT NULL DEFAULT true,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ,
  CHECK (price_type = 'quote' OR price IS NOT NULL)
);
CREATE INDEX idx_company_services_company ON company_services (company_id, sort_order) WHERE deleted_at IS NULL;
CREATE INDEX idx_company_services_category ON company_services (category_key) WHERE deleted_at IS NULL AND is_active;
CREATE TRIGGER company_services_set_updated_at BEFORE UPDATE ON company_services FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- customers

-- The customers are the base's members (shown as Customers). Their saved addresses: Qatar's blue-plate
-- numbers (zone, street, building) are the main address; the map pin is optional.
CREATE TABLE customer_addresses (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id      UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  label          TEXT NOT NULL DEFAULT '' CHECK (char_length(label) <= 40),
  area_key       TEXT REFERENCES service_areas(key) ON UPDATE CASCADE ON DELETE SET NULL,
  zone           TEXT NOT NULL DEFAULT '' CHECK (char_length(zone) <= 10),
  street         TEXT NOT NULL DEFAULT '' CHECK (char_length(street) <= 60),
  building       TEXT NOT NULL DEFAULT '' CHECK (char_length(building) <= 20),
  building_name  TEXT NOT NULL DEFAULT '' CHECK (char_length(building_name) <= 100),
  unit           TEXT NOT NULL DEFAULT '' CHECK (char_length(unit) <= 40),
  map_url        TEXT CHECK (char_length(map_url) <= 500),
  lat            NUMERIC(9,6) CHECK (lat BETWEEN -90 AND 90),
  lng            NUMERIC(9,6) CHECK (lng BETWEEN -180 AND 180),
  access_notes   TEXT NOT NULL DEFAULT '' CHECK (char_length(access_notes) <= 500),
  is_default     BOOLEAN NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ
);
CREATE INDEX idx_customer_addresses_member ON customer_addresses (member_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX customer_addresses_one_default ON customer_addresses (member_id) WHERE is_default AND deleted_at IS NULL;
CREATE TRIGGER customer_addresses_set_updated_at BEFORE UPDATE ON customer_addresses FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- bookings

-- One visit by one company: one category, up to four of its types (booking_lines), one team, one start.
-- From the app (a customer's account), the website's booking form (contact details, no account: a private
-- link instead) or the dashboards. Customers choose a time of day; the company confirms the exact arrival.
CREATE SEQUENCE booking_ref_seq START 40001;
CREATE TABLE bookings (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ref                  TEXT NOT NULL UNIQUE DEFAULT ('CLN-' || nextval('booking_ref_seq')),
  company_id           UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  member_id            UUID REFERENCES members(id) ON DELETE RESTRICT,
  source               TEXT NOT NULL CHECK (source IN ('app', 'website', 'dashboard', 'team_app')),
  lang                 TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'ar')),
  -- Who it's for
  customer_type        TEXT NOT NULL DEFAULT 'individual' CHECK (customer_type IN ('individual', 'business')),
  contact_name         TEXT NOT NULL CHECK (char_length(btrim(contact_name)) BETWEEN 1 AND 100),
  contact_phone        TEXT NOT NULL CHECK (char_length(contact_phone) BETWEEN 7 AND 30),
  contact_email        TEXT CHECK (char_length(contact_email) <= 200),
  business_name        TEXT CHECK (char_length(business_name) <= 160),
  vat_number           TEXT CHECK (char_length(vat_number) <= 40),
  -- What: the category, how it's priced, and every answer of the booking form (the kit's cleaned payload)
  category_key         TEXT NOT NULL REFERENCES service_categories(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  pricing              TEXT NOT NULL CHECK (pricing IN ('estimate', 'quote')),
  answers              JSONB NOT NULL DEFAULT '{}',
  instructions         TEXT CHECK (char_length(instructions) <= 1000),
  -- Where: the saved address it came from, and the address as it was when booked
  address_id           UUID REFERENCES customer_addresses(id) ON DELETE SET NULL,
  address              JSONB NOT NULL DEFAULT '{}',
  area_key             TEXT REFERENCES service_areas(key) ON UPDATE CASCADE ON DELETE SET NULL,
  -- When: immediate, or a date and a time of day (and an alternative date); then the exact arrival
  booking_type         TEXT NOT NULL DEFAULT 'scheduled' CHECK (booking_type IN ('immediate', 'scheduled')),
  preferred_date       DATE,
  time_window          TEXT CHECK (time_window IN ('morning', 'afternoon', 'evening')),
  alt_date             DATE,
  start_at             TIMESTAMPTZ,
  end_at               TIMESTAMPTZ,
  time_confirmed_at    TIMESTAMPTZ,
  -- Who and how long: the team size, the visit's hours, and whether Cleany brings the cleaning materials
  workers              INTEGER CHECK (workers BETWEEN 1 AND 20),
  hours                NUMERIC(5,2) CHECK (hours > 0),
  materials            BOOLEAN NOT NULL DEFAULT false,
  -- Where it stands (packages/rules/src/statuses.ts)
  status               TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'reviewing', 'visit_approval', 'visit_approved',
                         'visit_scheduled', 'inspected', 'quote_sent', 'quote_accepted', 'quote_declined', 'confirmed', 'assigned',
                         'in_progress', 'completed', 'cancelled', 'unable')),
  status_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  on_the_way_at        TIMESTAMPTZ,
  arrived_at           TIMESTAMPTZ,
  started_at           TIMESTAMPTZ,
  completed_at         TIMESTAMPTZ,
  cancelled_at         TIMESTAMPTZ,
  cancel_reason        TEXT CHECK (char_length(cancel_reason) <= 500),
  -- Money, always calculated on the server: the kit's estimate, one discount (the largest), VAT, total
  currency             TEXT NOT NULL DEFAULT 'QAR',
  estimate             JSONB,
  subtotal             NUMERIC(12,2) CHECK (subtotal >= 0),
  discount_kind        TEXT CHECK (discount_kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  discount_amount      NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  vat_amount           NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (vat_amount >= 0),
  total                NUMERIC(12,2) CHECK (total >= 0),
  payment_method       TEXT CHECK (payment_method IN ('cash', 'card_on_site', 'pay_link', 'online')),
  payment_status       TEXT NOT NULL DEFAULT 'due' CHECK (payment_status IN ('due', 'collected', 'outstanding', 'paid', 'refund_pending',
                         'refunded', 'partially_refunded', 'void')),
  -- The order fee taken from a partner's wallet (v1.8); the wallet row is wallet_tx.booking_id
  fee_pct              NUMERIC(5,2) CHECK (fee_pct BETWEEN 0 AND 100),
  fee_amount           NUMERIC(12,2) CHECK (fee_amount >= 0),
  -- The website's private link for customers without an account (hashed; can be replaced)
  tracking_token_hash  TEXT UNIQUE,
  idempotency_key      TEXT CHECK (char_length(idempotency_key) <= 100),
  -- Cleany's team member following it
  handled_by           UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (booking_type = 'immediate' OR preferred_date IS NOT NULL),
  CHECK (alt_date IS NULL OR alt_date <> preferred_date)
);
CREATE UNIQUE INDEX bookings_idempotency ON bookings (member_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX idx_bookings_company_status ON bookings (company_id, status, created_at DESC);
CREATE INDEX idx_bookings_member ON bookings (member_id, created_at DESC) WHERE member_id IS NOT NULL;
CREATE INDEX idx_bookings_status ON bookings (status, status_at DESC);
CREATE INDEX idx_bookings_start ON bookings (start_at) WHERE start_at IS NOT NULL;
CREATE INDEX idx_bookings_preferred ON bookings (preferred_date, time_window);
CREATE INDEX idx_bookings_created ON bookings (created_at DESC);
CREATE TRIGGER bookings_set_updated_at BEFORE UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The service types in a visit, each with its hours and price as booked
CREATE TABLE booking_lines (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id          UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  type_key            TEXT NOT NULL REFERENCES service_types(key) ON UPDATE CASCADE ON DELETE RESTRICT,
  company_service_id  UUID REFERENCES company_services(id) ON DELETE SET NULL,
  name_en             TEXT NOT NULL,
  name_ar             TEXT NOT NULL,
  hours               NUMERIC(5,2) CHECK (hours > 0),
  rate                NUMERIC(10,2) CHECK (rate >= 0),
  amount              NUMERIC(12,2) CHECK (amount >= 0),
  sort_order          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_booking_lines_booking ON booking_lines (booking_id, sort_order);

-- The timeline: every status change and action, by whom. Internal notes are never shown to the customer.
CREATE TABLE booking_events (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  booking_id  UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  -- status, quote.initial_sent, visit.scheduled, team.assigned, payment.collected, note…
  kind        TEXT NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_.]{1,59}$'),
  -- the booking's status after it, when it changed
  status      TEXT,
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('customer', 'company_user', 'admin', 'system')),
  actor_id    UUID,
  note        TEXT CHECK (char_length(note) <= 2000),
  data        JSONB NOT NULL DEFAULT '{}',
  is_internal BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_booking_events_booking ON booking_events (booking_id, created_at);

-- Quotations, kept apart (v1.8): the initial one (an estimate, with the free site visit) and the final one
-- (only after the inspection: the issue, the work, materials and parts, labour, the total, the time it takes)
CREATE TABLE booking_quotes (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL CHECK (kind IN ('initial', 'final')),
  amount          NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  min_amount      NUMERIC(12,2) CHECK (min_amount >= 0),
  max_amount      NUMERIC(12,2) CHECK (max_amount >= 0),
  issue_en        TEXT CHECK (char_length(issue_en) <= 1000),
  issue_ar        TEXT CHECK (char_length(issue_ar) <= 1000),
  -- [{ "en": "…", "ar": "…" }]
  work            JSONB NOT NULL DEFAULT '[]',
  -- [{ "name": { "en", "ar" }, "qty": 2, "price": 45, "amount": 90 }]
  materials       JSONB NOT NULL DEFAULT '[]',
  parts           NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (parts >= 0),
  labour          NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (labour >= 0),
  duration_value  NUMERIC(6,2) CHECK (duration_value > 0),
  duration_unit   TEXT CHECK (duration_unit IN ('hours', 'days')),
  note            TEXT CHECK (char_length(note) <= 2000),
  visit_minutes   INTEGER CHECK (visit_minutes > 0),
  visit_fee       NUMERIC(12,2) CHECK (visit_fee >= 0),
  valid_until     TIMESTAMPTZ,
  -- initial: sent → approved (the site visit) / declined · final: sent → accepted / declined / expired
  status          TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'approved', 'accepted', 'declined', 'expired', 'replaced')),
  sent_by_type    TEXT NOT NULL CHECK (sent_by_type IN ('company_user', 'admin', 'system')),
  sent_by         UUID,
  sent_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at      TIMESTAMPTZ,
  decline_reason  TEXT CHECK (char_length(decline_reason) <= 500)
);
CREATE INDEX idx_booking_quotes_booking ON booking_quotes (booking_id, kind, sent_at DESC);
CREATE UNIQUE INDEX booking_quotes_one_live ON booking_quotes (booking_id, kind) WHERE status IN ('sent', 'approved', 'accepted');

-- The site visit the provider schedules after the customer approves it, and the inspection's findings
-- (photos: attachments, site_visit / photo, private)
CREATE TABLE booking_site_visits (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id      UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  start_at        TIMESTAMPTZ NOT NULL,
  end_at          TIMESTAMPTZ NOT NULL,
  staff_id        UUID REFERENCES company_staff(id) ON DELETE SET NULL,
  status          TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'moved', 'done', 'cancelled')),
  inspected_at    TIMESTAMPTZ,
  issue_en        TEXT CHECK (char_length(issue_en) <= 1000),
  issue_ar        TEXT CHECK (char_length(issue_ar) <= 1000),
  findings        TEXT CHECK (char_length(findings) <= 4000),
  created_by_type TEXT NOT NULL CHECK (created_by_type IN ('company_user', 'admin', 'system')),
  created_by      UUID,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);
CREATE INDEX idx_booking_site_visits_booking ON booking_site_visits (booking_id, start_at DESC);
CREATE INDEX idx_booking_site_visits_staff ON booking_site_visits (staff_id, start_at) WHERE status = 'scheduled';
CREATE TRIGGER booking_site_visits_set_updated_at BEFORE UPDATE ON booking_site_visits FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The team members on a job (the same team does the whole visit)
CREATE TABLE booking_assignments (
  booking_id        UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  staff_id          UUID NOT NULL REFERENCES company_staff(id) ON DELETE RESTRICT,
  assigned_by_type  TEXT NOT NULL CHECK (assigned_by_type IN ('company_user', 'admin', 'system')),
  assigned_by       UUID,
  assigned_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_at        TIMESTAMPTZ,
  PRIMARY KEY (booking_id, staff_id)
);
CREATE INDEX idx_booking_assignments_staff ON booking_assignments (staff_id) WHERE removed_at IS NULL;

-- Money for a booking: charges (online, card or cash to the team, a payment link), refunds, and a
-- late-cancellation fee. An online payment counts only once the provider confirms it on the server.
CREATE TABLE booking_payments (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id          UUID NOT NULL REFERENCES bookings(id) ON DELETE RESTRICT,
  kind                TEXT NOT NULL CHECK (kind IN ('charge', 'refund', 'cancellation_fee')),
  method              TEXT NOT NULL CHECK (method IN ('cash', 'card_on_site', 'pay_link', 'online')),
  amount              NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  status              TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed', 'cancelled')),
  provider            TEXT,
  provider_ref        TEXT,
  collected_by_staff  UUID REFERENCES company_staff(id) ON DELETE SET NULL,
  recorded_by_type    TEXT NOT NULL CHECK (recorded_by_type IN ('customer', 'company_user', 'admin', 'system')),
  recorded_by         UUID,
  note                TEXT CHECK (char_length(note) <= 500),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_booking_payments_booking ON booking_payments (booking_id, created_at);
CREATE UNIQUE INDEX booking_payments_provider_ref ON booking_payments (provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE TRIGGER booking_payments_set_updated_at BEFORE UPDATE ON booking_payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Customers can't cancel a booking themselves: a partner's booking is cancelled when the company accepts a
-- request (free until 24 h before, 50 % after; fixed when the request is sent). Never for Cleany's services.
CREATE TABLE cancellation_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id        UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  reason            TEXT NOT NULL CHECK (reason IN ('plans', 'mistake', 'time', 'price', 'other')),
  note              TEXT CHECK (char_length(note) <= 500),
  fee_pct           NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (fee_pct BETWEEN 0 AND 100),
  fee_amount        NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'lapsed')),
  decided_at        TIMESTAMPTZ,
  decided_by_type   TEXT CHECK (decided_by_type IN ('company_user', 'admin', 'system')),
  decided_by        UUID,
  decision_note     TEXT CHECK (char_length(decision_note) <= 500),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX cancellation_requests_one_pending ON cancellation_requests (booking_id) WHERE status = 'pending';
CREATE INDEX idx_cancellation_requests_status ON cancellation_requests (status, created_at DESC);

-- A customer's rating of a finished visit. Reviews with links wait for moderation.
CREATE TABLE reviews (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id    UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE RESTRICT,
  company_id    UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  member_id     UUID REFERENCES members(id) ON DELETE SET NULL,
  rating        SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags          TEXT[] NOT NULL DEFAULT '{}',
  comment       TEXT CHECK (char_length(comment) <= 1000),
  status        TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'pending_moderation', 'hidden')),
  moderated_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  moderated_at  TIMESTAMPTZ,
  reply         TEXT CHECK (char_length(reply) <= 1000),
  replied_at    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reviews_company ON reviews (company_id, created_at DESC) WHERE status = 'published';
CREATE INDEX idx_reviews_moderation ON reviews (created_at) WHERE status = 'pending_moderation';
CREATE TRIGGER reviews_set_updated_at BEFORE UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------- wallets

-- A partner company's wallet, as a ledger: one row per movement. Money in is positive, out negative.
-- deposit (bank transfer: pending until someone at Cleany confirms it; a slip is an attachment
-- wallet_tx / proof, private) · order_fee (the agreement's commission when an order arrives) ·
-- order_payment (a partner order paid online through Cleany) · payout (paid to the company's bank) ·
-- refund (the opposite of the row it refunds, which becomes `refunded`) · adjustment (by Cleany, with a reason).
-- The balance is the sum of the rows that count (successful or refunded); companies.wallet_balance keeps it.
CREATE SEQUENCE wallet_tx_ref_seq START 1;
CREATE TABLE wallet_tx (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id       UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
  -- TX-2026-00041
  ref              TEXT NOT NULL UNIQUE,
  kind             TEXT NOT NULL CHECK (kind IN ('deposit', 'order_fee', 'order_payment', 'payout', 'refund', 'adjustment')),
  method           TEXT NOT NULL CHECK (method IN ('bank_transfer', 'card', 'online', 'wallet', 'admin')),
  amount           NUMERIC(12,2) NOT NULL CHECK (amount <> 0),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'successful', 'failed', 'refunded')),
  booking_id       UUID REFERENCES bookings(id) ON DELETE RESTRICT,
  order_total      NUMERIC(12,2),
  pct              NUMERIC(5,2),
  refund_of        UUID REFERENCES wallet_tx(id) ON DELETE RESTRICT,
  -- the bank's reference for a transfer
  reference        TEXT CHECK (char_length(reference) <= 100),
  note             TEXT CHECK (char_length(note) <= 500),
  -- why a transfer was rejected, or an adjustment made
  reason           TEXT CHECK (char_length(reason) <= 500),
  balance_after    NUMERIC(12,2),
  created_by_type  TEXT NOT NULL CHECK (created_by_type IN ('company_user', 'admin', 'system')),
  created_by       UUID,
  decided_by       UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind IN ('deposit', 'order_payment')) = (amount > 0) OR kind IN ('refund', 'adjustment')),
  CHECK (kind NOT IN ('order_fee', 'payout') OR amount < 0),
  CHECK (kind <> 'refund' OR refund_of IS NOT NULL)
);
CREATE INDEX idx_wallet_tx_company ON wallet_tx (company_id, created_at DESC);
CREATE INDEX idx_wallet_tx_pending ON wallet_tx (created_at) WHERE status = 'pending';
CREATE INDEX idx_wallet_tx_booking ON wallet_tx (booking_id) WHERE booking_id IS NOT NULL;
-- An order's fee is taken once (a refunded fee can be taken again later)
CREATE UNIQUE INDEX wallet_tx_one_order_fee ON wallet_tx (booking_id) WHERE kind = 'order_fee' AND status = 'successful';

-- Keeps companies.wallet_balance equal to the ledger
CREATE OR REPLACE FUNCTION wallet_refresh_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE companies c
     SET wallet_balance = COALESCE((SELECT SUM(t.amount) FROM wallet_tx t
                                     WHERE t.company_id = c.id AND t.status IN ('successful', 'refunded')), 0)
   WHERE c.id = NEW.company_id;
  RETURN NULL;
END;
$$;
CREATE TRIGGER wallet_tx_refresh_balance AFTER INSERT OR UPDATE OF status, amount ON wallet_tx
  FOR EACH ROW EXECUTE FUNCTION wallet_refresh_balance();

-- ---------------------------------------------------------------- the base's tables, for the Companies API

-- Error logs and slow requests also come from the Companies API
ALTER TABLE api_error_logs DROP CONSTRAINT api_error_logs_source_check;
ALTER TABLE api_error_logs ADD CONSTRAINT api_error_logs_source_check CHECK (source IN ('mobile_api', 'dashboard_api', 'partner_api', 'mobile_app', 'team_app'));
ALTER TABLE api_error_logs ADD COLUMN company_user_id UUID REFERENCES company_users(id) ON DELETE SET NULL;
