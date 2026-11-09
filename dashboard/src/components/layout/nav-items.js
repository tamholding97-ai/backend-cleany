import { Bell, Bug, ClipboardList, FileText, IdCard, Inbox, KeyRound, LayoutGrid, LifeBuoy, LockKeyhole, Power, Settings, Smartphone, Timer, UserCog } from "lucide-react";
import { FEATURES } from "@/lib/features";

// The sidebar. `group` -> messages nav.groups.<group>, `key` -> messages nav.items.<key>
// `permission` -> hidden unless the signed-in user has it (see useAuth().can)
// `superAdmin` -> only the super admin role sees it (the Super Admin section)
// `feature` -> hidden unless the project has it (lib/features)
// `badge` -> a count next to it (see the sidebar)
// A project adds its own group(s) here, usually after "platform".
export const NAV_GROUPS = [
  {
    group: "platform",
    items: [
      { key: "overview", href: "/dashboard", icon: LayoutGrid },
      { key: "members", href: "/members", icon: IdCard, permission: "members.view", feature: "appUsers" },
      { key: "feedback", href: "/feedback", icon: Inbox, permission: "feedback.manage", feature: "feedback", badge: "feedback" },
      { key: "notifications", href: "/notifications", icon: Bell, permission: "notifications.send", feature: "pushNotifications" },
    ],
  },
  {
    // What the app shows that the team edits
    group: "content",
    items: [
      { key: "support", href: "/support", icon: LifeBuoy, permission: "support.manage", feature: "appUsers" },
      { key: "legal", href: "/legal", icon: FileText, permission: "support.manage", feature: "appUsers" },
    ],
  },
  {
    group: "admin",
    items: [
      { key: "admins", href: "/admins", icon: UserCog, permission: "users.view" },
      { key: "roles", href: "/roles", icon: KeyRound, permission: "roles.view" },
      { key: "permissions", href: "/permissions", icon: LockKeyhole, permission: "roles.view" },
    ],
  },
  {
    // Only the super admin: settings where a mistake affects everyone at once
    group: "superAdmin",
    items: [
      { key: "appVersions", href: "/app-versions", icon: Smartphone, superAdmin: true, feature: "appVersions" },
      { key: "maintenance", href: "/maintenance", icon: Power, superAdmin: true, feature: "appUsers" },
      { key: "jobs", href: "/jobs", icon: Timer, superAdmin: true },
    ],
  },
  {
    group: "system",
    items: [
      { key: "settings", href: "/settings", icon: Settings, permission: "settings.view" },
      { key: "auditLog", href: "/audit-log", icon: ClipboardList, permission: "auditLog.view" },
      { key: "errorLogs", href: "/error-logs", icon: Bug, permission: "errorLogs.view" },
    ],
  },
].map((g) => ({ ...g, items: g.items.filter((item) => !item.feature || FEATURES[item.feature]) }));

// Pages that aren't in the sidebar but still get a top bar title (messages nav.titles.<key>)
const OTHER_ROUTES = [{ key: "accountSecurity", href: "/account/security" }];

const ALL_ROUTES = [...NAV_GROUPS.flatMap((g) => g.items), ...OTHER_ROUTES];

export function findRoute(pathname) {
  return ALL_ROUTES.find((r) => pathname === r.href || pathname.startsWith(`${r.href}/`));
}
