import { apiFetch } from "@/lib/api-client";
import { companyBlob, companyFetch } from "@/lib/company-api-client";

// The team and its schedule: Cleany's own (the Dashboard API: Operations -> Cleany team, Schedule) and a partner
// company's (the Companies API: its Team and Schedule pages). The same shapes on both sides, so the pages are shared.

const make = (fetcher, scope) => ({
  scope,
  // -> { members, services (what they can be trained for), days }
  list: () => fetcher("/api/v1/team"),
  // { name, nameAr, phone, jobTitle, skills, shift: { days, from, to }, daysOff, status, notes, qatarSince, lastJob, photo (a File,
  // required) } -> the member: sent as multipart (data: the member as JSON, photo)
  create: ({ photo, ...member }) => {
    const body = new FormData();
    body.append("data", JSON.stringify(member));
    if (photo) body.append("photo", photo);
    return fetcher("/api/v1/team", { method: "POST", body });
  },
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
  // Cleany Mart step 5: an invitation to the Team app -> { employeeId, code, expiresAt, link: { en, ar }, message: { en, ar } }
  invite: (id) => companyFetch(`/api/v1/team/${id}/invite`, { method: "POST" }),
  cancelInvite: (id) => companyFetch(`/api/v1/team/${id}/invite`, { method: "DELETE" }),
  // { id, isDriver, vehicle, plate, licenceNo, licenceExpiry, branches, available } -> the member
  driver: ({ id, ...body }) => companyFetch(`/api/v1/team/${id}/driver`, { method: "PATCH", body }),
  // After delivery 8: a driver's photo ({ id, file } -> the member, its driver.photo; removing -> the member) and the
  // photo itself (driver.photo.url -> a Blob, signed in)
  driverPhoto: ({ id, file }) => {
    const body = new FormData();
    body.append("photo", file);
    return companyFetch(`/api/v1/team/${id}/driver/photo`, { method: "POST", body });
  },
  removeDriverPhoto: (id) => companyFetch(`/api/v1/team/${id}/driver/photo`, { method: "DELETE" }),
  // Any member's photo (a driver's is the same one): { id, file } -> the member (its photo); removing -> the member
  memberPhoto: ({ id, file }) => {
    const body = new FormData();
    body.append("photo", file);
    return companyFetch(`/api/v1/team/${id}/photo`, { method: "POST", body });
  },
  removeMemberPhoto: (id) => companyFetch(`/api/v1/team/${id}/photo`, { method: "DELETE" }),
  photo: (url) => companyBlob(url),
};

// The Team app's invitation page (signed out): { code } -> { employeeId, name, nameAr, company, expiresAt };
// joining sets the member's password ({ code, password, signIn: false } -> { employeeId, signedIn: false })
export const staffJoinService = {
  invitation: (code) => companyFetch("/api/v1/staff/auth/join", { query: { code } }),
  join: ({ code, password }) => companyFetch("/api/v1/staff/auth/join", { method: "POST", body: { code, password, signIn: false } }),
};
