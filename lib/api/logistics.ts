import { api, apiRequest } from "./client";
import type {
  Delivery,
  DeliveryApplication,
  DeliveryInput,
  DeliveryList,
  LogisticsConfig,
  StartPreview,
  Tracking,
} from "@/lib/logistics";
export * from "@/lib/logistics";
const base = "/api/logistics";
const task = (id: string) => `${base}/tasks/${encodeURIComponent(id)}`;
export const logisticsApi = {
  config: async (signal?: AbortSignal) =>
    (
      await api.get<{ data: LogisticsConfig }>(`${base}/config`, {
        auth: false,
        signal,
      })
    ).data,
  list: (
    role: "user" | "tasker",
    scope: string,
    page = 1,
    filters: Record<string, string> = {},
    signal?: AbortSignal,
  ) => {
    const path =
      scope === "feed"
        ? "/feed"
        : role === "tasker"
          ? "/rider/tasks"
          : "/tasks";
    const query = new URLSearchParams({
      ...filters,
      scope,
      page: String(page),
    });
    return api.get<DeliveryList>(`${base}${path}?${query}`, { signal });
  },
  get: async (id: string, signal?: AbortSignal) =>
    (await api.get<{ data: Delivery }>(task(id), { signal })).data,
  create: async (body: DeliveryInput) =>
    (await api.post<{ data: Delivery }>(`${base}/tasks`, body)).data,
  applications: async (id: string, signal?: AbortSignal) =>
    (
      await api.get<{ data: DeliveryApplication[] }>(
        `${task(id)}/applications`,
        { signal },
      )
    ).data,
  preview: async (id: string) =>
    (await api.get<{ data: StartPreview }>(`${task(id)}/start`)).data,
  code: async (id: string, signal?: AbortSignal) =>
    (
      await api.get<{ data: { paymentCode: string } }>(
        `${task(id)}/payment-code`,
        { signal },
      )
    ).data.paymentCode,
  tracking: async (id: string, signal?: AbortSignal) =>
    (await api.get<{ data: Tracking }>(`${task(id)}/tracking`, { signal }))
      .data,
  action: async <T = Delivery>(
    id: string,
    action: string,
    body?: unknown,
    method: "POST" | "PATCH" | "DELETE" = "POST",
  ) =>
    (await apiRequest<{ data: T }>(`${task(id)}/${action}`, { method, body }))
      .data,
};
