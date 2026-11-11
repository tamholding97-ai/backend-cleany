-- A company's own working hours (Team & schedule): each weekday closed or open from–to, and dates with other hours
-- or closed (holidays). Free times of day must fit inside them, Cleany's service hours and a team member's shift.
-- { "week": { "sat": { "from": "08:00", "to": "20:00" }, "fri": null, … }, "dates": { "2026-12-18": null, … } }
-- Empty: no limit of its own (Cleany's service hours only). Cleany's own company uses Booking form & rates.
ALTER TABLE companies ADD COLUMN work_hours JSONB NOT NULL DEFAULT '{}';
