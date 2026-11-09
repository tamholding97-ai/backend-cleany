import { apiFetch } from "@/lib/api-client";

export const attachmentsService = {
  // A picture for an owner in the API's attachments OWNERS registry (e.g. a member's photo). A new
  // single picture (cover, logo, photo) replaces the old one. -> { id, purpose, width, height, urls: { small, medium, large } }
  upload: ({ ownerType, ownerId, purpose, file }) => {
    const form = new FormData();
    form.set("ownerType", ownerType);
    form.set("ownerId", ownerId);
    form.set("purpose", purpose);
    form.set("file", file);
    return apiFetch("/api/v1/attachments", { method: "POST", body: form });
  },
  // Marked removed (kept on the server)
  remove: (id) => apiFetch(`/api/v1/attachments/${id}`, { method: "DELETE" }),
};

/**
 * After saving the owner (e.g. a member): uploads the picture chosen in the form, or removes the
 * current one. `choice` is the ImagePicker value: { file } | { remove: true } | {}.
 */
export async function savePicture({ ownerType, ownerId, purpose, current, choice }) {
  if (choice?.file) return attachmentsService.upload({ ownerType, ownerId, purpose, file: choice.file });
  if (choice?.remove && current) await attachmentsService.remove(current.id);
  return null;
}
