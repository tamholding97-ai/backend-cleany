import { created, ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { listMyDevices, registerDevice } from "./devices.service";
import { registerDeviceBody } from "./devices.validation";

// POST /api/v1/devices/register  (signed in)  { fcmToken }
// Headers: X-Device-Id, X-Platform (required), X-App-Version, Accept-Language. 201 first time, then 200.
export const register = route(async ({ req, member, client }) => {
  const { device, created: isNew } = await registerDevice(member, client, await parseBody(req, registerDeviceBody));
  return isNew ? created(device) : ok(device);
});

// GET /api/v1/devices  (signed in) - the member's devices that can receive notifications
export const list = route(async ({ member, client }) => ok(await listMyDevices(member, client)), { empty: [] });
