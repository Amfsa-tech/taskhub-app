import { getSupportScope } from "@/lib/support-context";
import { api } from "@/lib/api/client";

export type UploadPurpose =
  | "task_image"
  | "profile_picture"
  | "previous_work"
  | "portfolio"
  | "chat_attachment"
  | "completion_proof";
export type UploadReference = {
  public_id: string;
  version: number;
  signature: string;
  [key: string]: unknown;
};
export type UploadFile = {
  uri: string;
  name: string;
  type: string;
  size?: number;
};
export type UploadSlot = {
  name: string;
  publicId: string;
  uploadUrl: string;
  params: Record<string, string | number | boolean>;
};

/** File bytes go only to Cloudinary. TaskHub receives the signed upload response. */
export async function uploadFiles(
  purpose: UploadPurpose,
  files: UploadFile[],
  signal?: AbortSignal,
): Promise<UploadReference[]> {
  if (!files.length) return [];
  if (files.length > (purpose === "profile_picture" ? 1 : 5))
    throw new Error("Too many files selected.");
  const accountScope = getSupportScope();
  const { data } = await api.post<{
    data: { slots: UploadSlot[]; maxFileBytes: number };
  }>(
    "/api/uploads/sign",
    {
      purpose,
      files: files.map(({ name }) => ({ name })),
    },
    { signal },
  );
  if (data.slots.length !== files.length)
    throw new Error("Could not prepare all files. Please try again.");
  const uploads: UploadReference[] = [];
  for (const [index, file] of files.entries()) {
    if (getSupportScope() !== accountScope)
      throw new Error("Your account changed. Please select your files again.");
    if (file.size && file.size > data.maxFileBytes)
      throw new Error(`${file.name} is too large. Choose a smaller file.`);
    const slot = data.slots[index];
    if (
      !/^https:\/\/api\.cloudinary\.com\/v1_1\/[^/]+\/(image|raw)\/upload$/.test(
        slot.uploadUrl,
      )
    )
      throw new Error("Invalid upload destination.");
    const body = new FormData();
    for (const [key, value] of Object.entries(slot.params))
      body.append(key, String(value));
    body.append("file", {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as unknown as Blob);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 120_000);
    try {
      if (signal?.aborted) controller.abort();
      const response = await fetch(slot.uploadUrl, {
        method: "POST",
        body,
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          response.status === 413
            ? "File too large. Choose a smaller file."
            : "Could not upload your file. Please try again.",
        );
      if (
        !result ||
        result.public_id !== slot.publicId ||
        !result.signature ||
        !Number.isInteger(result.version)
      )
        throw new Error(
          "The upload response was incomplete. Please try again.",
        );
      uploads.push(result);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cancel);
    }
  }
  if (getSupportScope() !== accountScope)
    throw new Error("Your account changed. Please select your files again.");
  return uploads;
}
