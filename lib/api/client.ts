import { captureSupportRequest, clearSupportIssue, getSupportScope } from '@/lib/support-context';
// Thin typed fetch wrapper around the TaskHub backend.
//
// Responsibilities:
//   - Prefix relative paths with the configured base URL.
//   - JSON encode bodies and set headers.
//   - Inject the bearer token (set by the auth layer via `setApiToken`).
//   - Normalize all failures into a single `ApiError` carrying the backend's
//     `{ status, message }` payload so screens can show real messages.

import { signInDeviceHeaders } from '@/lib/device-model';
import { API_BASE_URL } from '@/lib/config';
import type { ApiErrorBody } from './types';

// Module-level token, kept in sync by the auth layer. Requests with
// `auth: true` (the default) attach it automatically.
let authToken: string | null = null;
let authSessionVersion = 0;
let authRefreshHandler: (() => Promise<string | null>) | null = null;
let refreshPromise: Promise<string | null> | null = null;
let refreshSessionVersion = -1;
let activityHandler: (() => void) | null = null;

export function setAuthActivityHandler(handler: (() => void) | null) {
  activityHandler = handler;
}
let emailVerificationHandler: ((details: { emailAddress?: string; retryAfter?: number }) => void) | undefined;

export function setEmailVerificationHandler(handler?: typeof emailVerificationHandler) {
  emailVerificationHandler = handler;
}

export function setApiToken(token: string | null, renewal = false): void {
  if (!renewal && authToken !== token) authSessionVersion += 1;
  authToken = token;
}

export function getApiToken(): string | null {
  return authToken;
}

export function setAuthRefreshHandler(handler: (() => Promise<string | null>) | null): void {
  authRefreshHandler = handler;
}

/** Renew a pinned background request through the same single-flight session renewal as foreground requests. */
export async function refreshApiToken(expectedToken: string): Promise<string | null> {
  if (authToken !== expectedToken || !authRefreshHandler) return null;
  const version = authSessionVersion;
  if (!refreshPromise || refreshSessionVersion !== version) {
    const pending = authRefreshHandler().finally(() => {
      if (refreshPromise === pending) refreshPromise = null;
    });
    refreshPromise = pending;
    refreshSessionVersion = version;
  }
  const renewed = await refreshPromise;
  return version === authSessionVersion ? renewed : null;
}

export class ApiError extends Error {
  /** HTTP status code, or 0 for network/transport failures. */
  readonly status: number;
  /** Parsed response body, when available. */
  readonly body?: ApiErrorBody | unknown;
  /** The refresh token worked, but this particular endpoint still rejected the new access token. */
  readonly afterSuccessfulRefresh: boolean;
  readonly requestId?: string;

  constructor(message: string, status: number, body?: unknown, afterSuccessfulRefresh = false) {
    const requestId = body && typeof body === 'object' && 'requestId' in body && typeof body.requestId === 'string' && /^[\w.:-]{1,200}$/.test(body.requestId) ? body.requestId : undefined;
    super(requestId ? `${message}\nError ID: ${requestId}` : message);
    this.requestId = requestId;
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.afterSuccessfulRefresh = afterSuccessfulRefresh;
  }

  /** Field names the backend flagged as missing (register/create-task flows). */
  get missingFields(): string[] | undefined {
    const body = this.body as ApiErrorBody | undefined;
    return body && typeof body === 'object' ? body.missingFields : undefined;
  }

  /** True when the backend rejected the request because email isn't verified. */
  get emailVerificationRequired(): boolean {
    const body = this.body as ApiErrorBody | undefined;
    return Boolean(body && typeof body === 'object' && (body.code === 'EMAIL_NOT_VERIFIED' || body.emailVerificationRequired));
  }

  /** Machine-readable reason when the backend supplies one (e.g. `no_password_set`). */
  get code(): string | undefined {
    const body = this.body as ApiErrorBody | undefined;
    return body && typeof body === 'object' ? body.code : undefined;
  }

  /**
   * True when the account authenticates via Google only and has no password to
   * change — `POST /api/auth/set-password` is the right call instead.
   */
  get isNoPasswordSet(): boolean {
    return this.code === 'no_password_set';
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  method?: HttpMethod;
  /** JSON-serializable request body. */
  body?: unknown;
  /** Attach the stored bearer token. Defaults to true. */
  auth?: boolean;
  /** Override the token for this single request. */
  token?: string;
  /** Extra headers, merged over the defaults. */
  headers?: Record<string, string>;
  /** Provider switches must bypass the device HTTP cache too. */
  cache?: 'no-store';
  /** Abort signal for cancellation (e.g. from React Query). */
  signal?: AbortSignal;
  /** Request deadline. JSON requests default to 45s; uploads default to 120s. */
  timeoutMs?: number;
  /** Internal guard which prevents an auth refresh request from refreshing itself. */
  skipAuthRefresh?: boolean;
  /** Internal marker used to avoid discarding a valid refreshed session. */
  afterSuccessfulRefresh?: boolean;
}

async function requestApiData<T = unknown>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const {
    method = 'GET',
    body,
    auth = true,
    token,
    headers = {},
    signal,
    timeoutMs,
    skipAuthRefresh = false,
    afterSuccessfulRefresh = false,
  } = options;

  const url = path.startsWith('http')
    ? path
    : `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;

  // FormData bodies (e.g. chat attachments, task images) must go out as
  // multipart/form-data — let fetch set the Content-Type + boundary itself.
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const finalHeaders: Record<string, string> = {
    Accept: 'application/json',
    'X-Client-Platform': 'mobile',
    ...signInDeviceHeaders(path, method),
    ...headers,
  };
  if (body !== undefined && !isFormData) {
    finalHeaders['Content-Type'] = 'application/json';
  }

  const bearer = token ?? (auth ? authToken : null);
  const requestSessionVersion = authSessionVersion;
  if (bearer) {
    finalHeaders.Authorization = `Bearer ${bearer}`;
  }

  let response: Response;
  const controller = new AbortController();
  const deadline = timeoutMs ?? (isFormData ? 120_000 : 45_000);
  let timedOut = false;
  const abortFromCaller = () => controller.abort();
  signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, deadline);
  try {
    response = await fetch(url, {
      cache: options.cache,
      method,
      headers: finalHeaders,
      body: body !== undefined ? (isFormData ? (body as FormData) : JSON.stringify(body)) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiError('The request took too long. Please try again.', 0, {
        code: 'request_timeout',
      });
    }
    throw new ApiError(
      'Network request failed. Check your connection and try again.',
      0,
      err,
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abortFromCaller);
  }

  if (response.status === 401 && path === '/api/wallet/withdraw') {
    const rejection = await response.clone().json().catch(() => null);
    if (rejection?.code === 'INCORRECT_PIN' || /^incorrect transaction pin$/i.test(rejection?.message ?? '')) {
      throw new ApiError(rejection.message || 'Incorrect transaction PIN', 401, rejection);
    }
  }

  if (response.status === 401 && auth && bearer && !skipAuthRefresh && !token && authRefreshHandler) {
    // A late response from an old role/session must never renew or revoke the
    // current one. A request that explicitly pins a bearer stays pinned.
    if (bearer && authToken && bearer !== authToken) {
      if (requestSessionVersion !== authSessionVersion) {
        throw new ApiError('Your account mode changed. Please try this action again.', 409, { code: 'session_changed' }, true);
      }
      return requestApiData<T>(path, { ...options, skipAuthRefresh: true, afterSuccessfulRefresh: true });
    }
    if (!refreshPromise || refreshSessionVersion !== requestSessionVersion) {
      const pending = authRefreshHandler().finally(() => {
        if (refreshPromise === pending) refreshPromise = null;
      });
      refreshPromise = pending;
      refreshSessionVersion = requestSessionVersion;
    }
    const refreshedToken = await refreshPromise;
    if (requestSessionVersion !== authSessionVersion) {
      throw new ApiError('Your account mode changed. Please try this action again.', 409, { code: 'session_changed' }, true);
    }
    if (refreshedToken) {
      return requestApiData<T>(path, {
        ...options,
        token: refreshedToken,
        skipAuthRefresh: true,
        afterSuccessfulRefresh: true,
      });
    }
  }

  // Parse body defensively — some endpoints may return empty bodies.
  const raw = await response.text();
  let data: unknown = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw;
    }
  }

  if (!response.ok) {
    if (response.status >= 500 && data && typeof data === 'object' && !('requestId' in data)) {
      data = { ...data, requestId: response.headers?.get?.('X-Request-ID') || undefined };
    }
    if (response.status === 409 && (data as ApiErrorBody | undefined)?.code === 'TASK_STATE_CHANGED') {
      const [{ queryClient }, { refreshChangedTask, TASK_CHANGED_MESSAGE }] = await Promise.all([
        import('@/lib/query-client'), import('@/lib/task-conflict'),
      ]);
      await refreshChangedTask(queryClient, path);
      throw new ApiError(TASK_CHANGED_MESSAGE, response.status, data);
    }
    const message =
      (data && typeof data === 'object' && 'message' in data
        ? String((data as ApiErrorBody).message)
        : null) || `Request failed (${response.status})`;
    const error = new ApiError(message, response.status, data, afterSuccessfulRefresh);
    // Support tickets are allowed with an unconfirmed email, so never bounce them to the verify screen.
    if (auth && bearer && bearer === authToken && response.status === 403 && error.emailVerificationRequired && !path.startsWith('/api/support')) {
      emailVerificationHandler?.(data as { emailAddress?: string; retryAfter?: number });
    }
    throw error;
  }

  if (auth && bearer && bearer === authToken) activityHandler?.();
  return data as T;
}

export async function apiRequest<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const requestScope = getSupportScope();
  const method = options.method || 'GET';
  try {
    if (process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY?.trim()) {
      const { captchaRequiredFor, requestCaptchaToken } = await import('@/lib/captcha');
      if (captchaRequiredFor(path, method)) {
        const token = await requestCaptchaToken();
        options = { ...options, headers: { ...options.headers, 'cf-turnstile-response': token } };
      }
    }
    const data = await requestApiData<T>(path, options);
    clearSupportIssue(`${method}:${path}`, requestScope);
    return data;
  } catch (error) {
    if (!options.signal?.aborted) captureSupportRequest(path, method, error, requestScope);
    throw error;
  }
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
