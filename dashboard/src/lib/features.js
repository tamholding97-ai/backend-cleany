// Which parts this project has (the project generator sets them from project.yaml). Off: their menu
// items and pages are hidden. The APIs decide what is actually allowed; this only shapes the dashboard.
export const FEATURES = {
  // App users (the Mobile API): Members, Notifications, Help & Support, Legal pages, Maintenance mode
  appUsers: true,
  // One-way feedback from the app (Feedback)
  feedback: true,
  // Super Admin -> App versions
  appVersions: true,
  // Push notifications (Firebase): Notifications -> send to members
  pushNotifications: true,
  // Two-step verification for admins (an authenticator app)
  adminTwoFactor: true,
  // The light / dark switch in the top bar
  darkMode: true,
};
