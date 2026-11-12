-- Customers' support requests (the app's Help → Requests): about a booking or not, a type, what happened, up to 4
-- photos (attachments, owner_type 'support_request', kept private) and a phone to call back. Cleany's team
-- (Operations -> Support requests) answers and moves them open → in review → resolved; the customer sees the
-- replies and can add to the request. Internal notes stay with the team.
CREATE SEQUENCE support_request_seq START 1001;

CREATE TABLE support_requests (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  -- SR-1001
  ref            TEXT NOT NULL UNIQUE DEFAULT ('SR-' || nextval('support_request_seq')),
  member_id      UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  booking_id     UUID REFERENCES bookings(id) ON DELETE SET NULL,
  company_id     UUID REFERENCES companies(id) ON DELETE SET NULL,
  type           TEXT NOT NULL CHECK (type IN ('booking', 'team', 'damage', 'payment', 'app', 'account', 'other')),
  description    TEXT NOT NULL CHECK (char_length(btrim(description)) BETWEEN 5 AND 2000),
  contact_phone  TEXT CHECK (char_length(contact_phone) <= 30),
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_review', 'resolved')),
  assigned_to    UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at    TIMESTAMPTZ,
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_support_requests_member ON support_requests (member_id, created_at DESC);
CREATE INDEX idx_support_requests_status ON support_requests (status, last_activity_at DESC);
CREATE TRIGGER support_requests_set_updated_at BEFORE UPDATE ON support_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The request's conversation: the customer's and the team's messages (the customer sees them), the team's internal
-- notes, and the status changes
CREATE TABLE support_request_events (
  id          BIGSERIAL PRIMARY KEY,
  request_id  UUID NOT NULL REFERENCES support_requests(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('message', 'note', 'status')),
  actor_type  TEXT NOT NULL CHECK (actor_type IN ('customer', 'admin', 'system')),
  actor_id    UUID,
  body        TEXT CHECK (char_length(body) <= 2000),
  status      TEXT CHECK (status IN ('open', 'in_review', 'resolved')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_support_request_events ON support_request_events (request_id, created_at);
