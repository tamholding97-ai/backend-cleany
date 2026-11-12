import { apiFetch } from "@/lib/api-client";
import { companyFetch } from "@/lib/company-api-client";

// The team and its schedule: Cleany's own (the Dashboard API: Operations -> Cleany team, Schedule) and a partner
// company's (the Companies API: its Team and Schedule pages). The same shapes on both sides, so the pages are shared.

const make = (fetcher, scope) => ({
  scope,
  // -> { members, services (what they can be trained for), days }
  list: () => fetcher("/api/v1/team"),
  // { name, nameAr, phone, jobTitle, skills, shift: { days, from, to }, daysOff, status, notes } -> the member
  create: (body) => fetcher("/api/v1/team", { method: "POST", body }),
  update: ({ id, ...body }) => fetcher(`/api/v1/team/${id}`, { method: "PATCH", body }),
  remove: (id) => fetcher(`/api/v1/team/${id}`, { method: "DELETE" }),
  // { from, days, companyId? } -> { from, days, today, members: [{ …, days: [{ day, shift, items }] }] } (+ companies on Cleany's side)
  schedule: (query) => fetcher("/api/v1/schedule", { query }),
});

export const cleanyTeamService = make(apiFetch, "cleany");
export const companyTeamService = {
  ...make(companyFetch, "company"),
  // -> { saved, week: { sat: { from, to } | null, … }, dates, service } (the company's working hours, and Cleany's service hours)
  workHours: () => companyFetch("/api/v1/work-hours"),
  saveWorkHours: (body) => companyFetch("/api/v1/work-hours", { method: "PUT", body }),
  // The Team app sign-in for a member: { password? } (empty: one is made up) -> { employeeId, enabled, password (made up: shown once) }
  loginOn: ({ id, password }) => companyFetch(`/api/v1/team/${id}/login`, { method: "POST", body: password ? { password } : {} }),
  loginOff: (id) => companyFetch(`/api/v1/team/${id}/login`, { method: "DELETE" }),
};
