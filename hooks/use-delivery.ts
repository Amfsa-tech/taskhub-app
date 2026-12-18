import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  logisticsApi,
  isTrackingStage,
  type StartPreview,
} from "@/lib/api/logistics";

export function useDelivery(
  id: string,
  accountId: string | undefined,
  role: "user" | "tasker" | null,
) {
  const cache = useQueryClient();
  const scope = `${role}:${accountId}:${id}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [error, setError] = useState("");
  const [needsFunds, setNeedsFunds] = useState(false);
  const [preview, setPreview] = useState<StartPreview | null>(null);
  const [editingPrice, setEditingPrice] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const owner = role === "user";
  const detail = useQuery({
    queryKey: ["delivery", accountId, role, id],
    queryFn: ({ signal }) => logisticsApi.get(id, signal),
    enabled: !!id && !!accountId && !!role,
    refetchInterval: (query) =>
      ["completed", "cancelled"].includes(query.state.data?.stage ?? "")
        ? false
        : 12_000,
  });
  const delivery = detail.data;
  const applications = useQuery({
    queryKey: ["delivery-applications", accountId, id],
    queryFn: ({ signal }) => logisticsApi.applications(id, signal),
    enabled: !!accountId && owner && delivery?.stage === "posted",
    refetchInterval: 12_000,
  });
  const tracking = useQuery({
    queryKey: ["delivery-tracking", accountId, role, id],
    queryFn: ({ signal }) => logisticsApi.tracking(id, signal),
    enabled: !!accountId && !!delivery && isTrackingStage(delivery.stage),
    refetchInterval: 12_000,
    retry: false,
  });
  const paymentCode = useQuery({
    queryKey: ["delivery-payment-code", accountId, id],
    queryFn: ({ signal }) => logisticsApi.code(id, signal),
    enabled:
      !!accountId && owner && delivery?.stage === "awaiting_payment_code",
    retry: false,
  });
  const lock = lockedUntil || delivery?.paymentCodeLockedUntil;
  const codeLocked = !!lock && new Date(lock).getTime() > now;
  useEffect(() => {
    if (!codeLocked) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [codeLocked]);
  useEffect(() => {
    working.current = false;
    setBusy(false);
    setEditingPrice(false);
    setPreview(null);
    setError("");
    setNeedsFunds(false);
    setLockedUntil(null);
  }, [id, accountId, role]);
  async function refresh() {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ["delivery", accountId, role, id] }),
      cache.invalidateQueries({
        queryKey: ["delivery-applications", accountId, id],
      }),
      cache.invalidateQueries({ queryKey: ["deliveries"] }),
      cache.invalidateQueries({ queryKey: ["wallet"] }),
      cache.invalidateQueries({ queryKey: ["taskerWallet"] }),
      cache.invalidateQueries({ queryKey: ["taskerPerformance"] }),
      cache.invalidateQueries({ queryKey: ["taskers", "performance"] }),
      cache.invalidateQueries({ queryKey: ["currentUser"] }),
    ]);
  }
  async function run(
    action: string,
    body?: unknown,
    method: "POST" | "PATCH" | "DELETE" = "POST",
  ) {
    if (working.current) return false;
    const startedScope = currentScope.current;
    const current = () =>
      mounted.current && currentScope.current === startedScope;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await logisticsApi.action(id, action, body, method);
      if (!current()) return false;
      if (action === "start") {
        setPreview(null);
        setNeedsFunds(false);
      }
      if (action === "price") {
        setEditingPrice(false);
        const next = await logisticsApi.preview(id);
        if (!current()) return false;
        setPreview(next);
      }
      await refresh();
      return true;
    } catch (caught) {
      if (!current()) return false;
      const failure = caught as {
        message?: string;
        body?: Record<string, unknown>;
        data?: Record<string, unknown>;
      };
      const data = failure.body || failure.data || {};
      let message =
        failure.message || "Could not update this delivery. Please try again.";
      if (data.code === "PRICE_CHANGED") {
        const next = await logisticsApi.preview(id).catch(() => null);
        if (!current()) return false;
        setPreview(next);
        message =
          "The delivery fee changed. Check the new amount and confirm again.";
      }
      if (data.code === "INSUFFICIENT_FUNDS") {
        setNeedsFunds(true);
        setPreview(null);
      }
      if (data.code === "RIDER_BUSY") {
        setPreview(null);
        message += " Accept another rider below.";
      }
      if (data.code === "CANCEL_NOT_ALLOWED")
        message += " Please contact support.";
      if (
        data.code === "INVALID_PAYMENT_CODE" &&
        data.attemptsLeft !== undefined
      )
        message += ` ${data.attemptsLeft} attempts remaining.`;
      if (data.code === "PAYMENT_CODE_LOCKED") {
        setLockedUntil(
          typeof data.lockedUntil === "string"
            ? data.lockedUntil
            : new Date(Date.now() + 30 * 60_000).toISOString(),
        );
        setNow(Date.now());
      }
      setError(message);
      await refresh();
      return false;
    } finally {
      if (current()) {
        working.current = false;
        setBusy(false);
      }
    }
  }
  async function openStart() {
    if (working.current) return;
    const startedScope = currentScope.current;
    const current = () =>
      mounted.current && currentScope.current === startedScope;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await logisticsApi.preview(id);
      if (!current()) return;
      setPreview(next);
      setNeedsFunds(false);
    } catch (error) {
      if (!current()) return;
      setError(
        error instanceof Error
          ? error.message
          : "Could not load the agreed fee. Please retry.",
      );
    } finally {
      if (current()) {
        working.current = false;
        setBusy(false);
      }
    }
  }
  return {
    delivery,
    detail,
    applications,
    tracking,
    paymentCode,
    busy,
    error,
    setError,
    needsFunds,
    preview,
    setPreview,
    editingPrice,
    setEditingPrice,
    codeLocked,
    run,
    openStart,
    refresh,
  };
}
