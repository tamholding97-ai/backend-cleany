import { settings, updateSetting } from "@/modules/notifications/notifications.controller";

export const GET = settings;
export const PATCH = updateSetting;
export const dynamic = "force-dynamic";
