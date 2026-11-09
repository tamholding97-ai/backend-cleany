-- Roles of this project besides Super Admin and Admin (their permissions are set on the Permissions page).
INSERT INTO roles (key, name_en, name_ar, sort_order) VALUES
  ('operations', 'Operations', 'Operations', 30),
  ('sales', 'Sales', 'Sales', 40),
  ('partnerships', 'Partnerships', 'Partnerships', 50),
  ('finance', 'Finance', 'Finance', 60),
  ('editor', 'Editor', 'Editor', 70)
ON CONFLICT (key) DO NOTHING;
