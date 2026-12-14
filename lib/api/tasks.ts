import { taskCategoryLabel, taskLocationLabel } from '@/lib/task-presentation';
import { requireTaskDescription, taskPosterId } from '@/lib/task-content';
import { isUrgent } from '@/lib/task-urgency';
import { canReopenTask, taskDeadlineDate, requireAvailableTask, taskIsAvailable, withTaskDeadline, biddingNotice, taskDeadlineLabel } from '@/lib/task-deadline';
// Tasks API bindings + view mappers for the TaskHub backend.
//
// The list endpoints return `{ status, count, totalPages, currentPage, tasks }`.
// `taskToCard` adapts a backend task onto the `TaskCard` view model so screens
// can render real data through the existing design components unchanged.

import type {
  BadgeKind,
  CompletedTask as CompletedTaskModel,
  InProgressTask as InProgressTaskModel,
  Task as TaskCardModel,
} from '@/components/taskhub/task-card';
import type { PickedImage } from '@/lib/image-picker';
import { api } from './client';

export type TaskStatus =
  | 'open'
  | 'assigned'
  | 'in-progress'
  | 'awaiting-confirmation'
  | 'completed'
  | 'cancelled'
  | 'closed';

export type TaskEscrowStatus =
  | 'not_held'
  | 'held'
  | 'release_requested'
  | 'released'
  | 'refund_requested'
  | 'refunded';

export interface CategoryRef {
  _id: string;
  name: string;
  displayName: string;
  description?: string;
}

export interface TaskImage {
  url: string;
  publicId: string;
}

export interface CompletionSubmission {
  note?: string;
  submittedBy?: string;
  submittedAt?: string;
  attachments?: {
    url: string;
    publicId?: string;
    type?: string;
    name?: string;
    size?: number;
  }[];
}

export interface TaskLocation {
  latitude?: number;
  longitude?: number;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
}

export interface TaskUserRef {
  _id: string;
  fullName?: string;
  profilePicture?: string;
}

export interface TaskTaskerRef {
  _id: string;
  firstName?: string;
  lastName?: string;
  profilePicture?: string;
}

export interface TaskBidTaskerRef {
  _id: string;
  firstName?: string;
  lastName?: string;
  profilePicture?: string;
  bio?: string;
  averageRating?: number;
}

export interface TaskBid {
  _id: string;
  tasker: TaskBidTaskerRef;
  amount: number;
  message?: string;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  closedReason?: string;
  bidType?: 'custom' | 'fixed' | 'invitation' | 'invite';
  invitedByUser?: boolean;
  taskerConfirmed?: boolean;
  createdAt: string;
}

export interface Task {
  _id: string;
  title: string;
  description: string;
  mainCategory?: CategoryRef | string | null;
  subCategory?: CategoryRef | string | null;
  budget: number;
  isBiddingEnabled: boolean;
  status: TaskStatus;
  tags?: string[];
  images?: TaskImage[];
  location?: TaskLocation | null;
  deadline?: string | null;
  biddingClosed?: boolean;
  bidSelectionEndsAt?: string | null;
  serverStatus?: TaskStatus;
  cancellationReason?: string | null;
  user?: TaskUserRef | string;
  assignedTasker?: TaskTaskerRef | null;
  rating?: number | null;
  reviewText?: string | null;
  ratedAt?: string | null;
  // Reverse review: the assigned tasker rating the client (see `rateClient`).
  clientRating?: number | null;
  clientReviewText?: string | null;
  clientRatedAt?: string | null;
  escrowStatus?: TaskEscrowStatus;
  /** Escrow and tasker-borne fee breakdown, stored at bid acceptance. */
  escrowAmount?: number;
  platformFee?: number;
  taskerPayout?: number;
  completedAt?: string | null;
  completionSubmittedAt?: string | null;
  completionSubmission?: CompletionSubmission | null;
  // Present on `getUserTasks` (per-task bid summary).
  bidCount?: number;
  pendingBidCount?: number;
  // Present on `getTaskById` when the caller owns the task.
  bids?: TaskBid[];
  hireRequests?: TaskBid[];
  taskerBidInfo?: Partial<import('./bids').TaskerBid> & { hasBid: boolean };
  createdAt: string;
  updatedAt: string;
}

export interface TasksListResponse {
  status: string;
  count: number;
  totalPages: number;
  currentPage: number;
  tasks: Task[];
}

export interface TaskListParams {
  page?: number;
  limit?: number;
  status?: TaskStatus;
  /** Case-insensitive server-side match over title/description. */
  search?: string;
}

function toQuery(params: object): string {
  const usp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') usp.append(key, String(value));
  }
  const qs = usp.toString();
  return qs ? `?${qs}` : '';
}

async function taskHistoryPages(path: string, params: TaskListParams, signal?: AbortSignal): Promise<TasksListResponse> {
  const first = await api.get<TasksListResponse>(`${path}${toQuery({ ...params, limit: params.limit || 100 })}`, { signal });
  if (params.page) return first;
  const tasks = [...first.tasks];
  for (let page = 2; page <= (first.totalPages || 1); page++) {
    const next = await api.get<TasksListResponse>(`${path}${toQuery({ ...params, limit: params.limit || 100, page })}`, { signal });
    tasks.push(...next.tasks);
  }
  return { ...first, tasks: [...new Map(tasks.map((task) => [task._id, task])).values()] };
}

/** Tasks posted by the authenticated user. Requires a bearer token. */
export async function getUserTasks(params: TaskListParams = {}, signal?: AbortSignal) {
  const result = await taskHistoryPages('/api/tasks/user/tasks', params, signal);
  const tasks = result.tasks.map((task) => withTaskDeadline(task));
  if (params.status === 'closed') {
    const pending = await taskHistoryPages('/api/tasks/user/tasks', { ...params, status: 'open' }, signal);
    tasks.push(...pending.tasks.map((task) => withTaskDeadline(task)).filter((task) => task.status === 'closed'));
  }
  return { ...result, tasks: [...new Map(tasks.filter((task) => !params.status || task.status === params.status).map((task) => [task._id, task])).values()] };
}

/** Open tasks visible to the current account. */
export async function getTasks(params: TaskListParams = {}, signal?: AbortSignal) {
  const result = await api.get<TasksListResponse>(`/api/tasks${toQuery(params)}`, { signal });
  return { ...result, tasks: result.tasks.filter((task) => taskIsAvailable(task)) };
}

/** Single task by id. Public, but returns bids when the caller owns the task. */
export async function getTaskById(id: string, signal?: AbortSignal) {
  const result = await api.get<{ status: string; task?: Task; data?: { task?: Task } }>(`/api/tasks/${id}`, { signal });
  const task = result.task || result.data?.task;
  if (!task || task._id !== id) throw new Error('Could not load the requested task. Please retry.');
  return { ...result, task: withTaskDeadline(task) };
}

/** Scan the public, paginated open list; the backend has no public poster filter. */
export async function getClientOpenTasks(clientId: string, signal?: AbortSignal) {
  const found = new Map<string, Task>();
  let pages = 1;
  for (let page = 1; page <= pages && found.size < 4; page++) {
    const result = await getTasks({ status: 'open', limit: 50, page }, signal);
    if (page === 1) pages = Math.max(1, Number(result.totalPages) || 1);
    for (const task of result.tasks) if (taskPosterId(task) === clientId) found.set(task._id, task);
  }
  return [...found.values()].slice(0, 4);
}

export interface UpdateTaskPayload {
  location?: { address: string };
  title?: string;
  description?: string;
  budget?: number;
  deadline?: string | null;
}

/**
 * Edit a posted task (owner only). Only the simple fields the post flow
 * collects — category, images, and location changes remain cancel-and-repost.
 */
export async function updateTask(id: string, payload: UpdateTaskPayload) {
  const current = (await getTaskById(id)).task;
  requireAvailableTask(current);
  if (Object.prototype.hasOwnProperty.call(payload, 'description') && payload.description !== current.description) payload = { ...payload, description: requireTaskDescription(payload.description) };
  return api.put<{ status: string; message: string; task: Task }>(`/api/tasks/${id}`, { ...payload, ...(payload.deadline !== undefined ? { deadline: taskDeadlineDate(payload.deadline) } : {}) });
}

export interface TaskerMatch {
  _id: string;
  firstName?: string;
  lastName?: string;
  profilePicture?: string;
  bio?: string;
  averageRating?: number;
  ratingCount?: number;
  isVerified?: boolean;
  completedJobs?: number;
  primaryCategory?: string | null;
  area?: string | null;
  city?: string | null;
  residentState?: string;
  distance?: number; // kilometres, present only when the task has coordinates
}

export interface TaskMatchesResponse {
  status: string;
  count: number;
  matches: TaskerMatch[];
}

/** Smart-match taskers for a task. Owner-only; requires a bearer token. */
export function getTaskMatches(id: string, signal?: AbortSignal) {
  return api.get<TaskMatchesResponse>(`/api/tasks/${id}/matches`, { signal });
}

/**
 * Hold the task's budget in escrow so the poster can engage a tasker. Idempotent: a task
 * already funded returns 200. Answers 402 INSUFFICIENT_FUNDS (amount/walletBalance/shortfall)
 * when the wallet is short.
 */
export function fundTask(id: string) {
  return api.post<{ status: string; message?: string }>(`/api/tasks/${id}/fund`, {});
}

/** Check an amount against a task's category price guidance (GET /api/tasks/:id/price-guide). */
export function getPriceGuide(id: string, amount?: number, signal?: AbortSignal) {
  const query = amount != null ? `?amount=${encodeURIComponent(String(amount))}` : '';
  return api.get<any>(`/api/tasks/${id}/price-guide${query}`, { signal });
}

/** A single tasker's public profile (GET /api/taskers/:id). */
export interface TaskerProfile {
  _id: string;
  firstName?: string;
  lastName?: string;
  profilePicture?: string;
  bio: string;
  averageRating: number;
  completedJobs: number;
  amountEarned?: number | null;
  primaryCategory: string | null;
  subCategories?: { _id: string; name?: string; displayName?: string; description?: string }[];
  services?: string[];
  area: string | null;
  residentState: string | null;
  previousWork: { url: string; publicId?: string }[];
  websiteLink: string;
  isVerified: boolean;
  memberSince: string | null;
}

/** A review a client left about a tasker (GET /api/taskers/:id/reviews). */
export interface TaskerReview {
  taskId: string;
  taskTitle: string;
  taskCategory: string | null;
  rating: number;
  reviewText: string | null;
  ratedAt: string | null;
  reviewer: { fullName: string | null; profilePicture: string | null } | null;
}

export interface TaskerReviewsResponse {
  status: string;
  data: {
    taskerId: string;
    taskerName: string;
    taskerAverageRating: number;
    reviews: TaskerReview[];
    pagination: { total: number; page: number; limit: number; pages: number };
  };
}

/** A single tasker's public profile. Public — no auth required. */
export function getTaskerById(id: string, signal?: AbortSignal) {
  return api.get<{ status: string; data: TaskerProfile }>(`/api/taskers/${id}`, {
    signal,
    auth: false,
  });
}

/** Reviews clients left about a tasker. Public — no auth required. */
export function getTaskerReviews(id: string, page: number, signal?: AbortSignal) {
  return api.get<TaskerReviewsResponse>(`/api/taskers/${id}/reviews?page=${page}&limit=5`, { signal, auth: false });
}

export interface NearbyTaskersResponse {
  success: boolean;
  data: TaskerMatch[];
}

export interface TaskerDirectoryResponse {
  success: boolean;
  data: TaskerMatch[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export function getTaskerDirectory(
  filters: { page: number; search?: string; category?: string; university?: string; minRating?: number; sort?: string },
  signal?: AbortSignal,
) {
  return api.get<TaskerDirectoryResponse>(`/api/taskers/directory${toQuery({
    page: filters.page,
    limit: 24,
    ...(filters.search ? { search: filters.search } : {}),
    ...(filters.category && filters.category !== 'All' ? { category: filters.category } : {}),
    ...(filters.university ? { university: filters.university } : {}),
    ...(filters.minRating ? { minRating: filters.minRating } : {}),
    ...(filters.sort ? { sort: filters.sort } : {}),
  })}`, { signal });
}

/**
 * Taskers matched to the authenticated profile's typed city and state.
 */
export function getNearbyTaskers(
  coords?: { latitude: number; longitude: number },
  signal?: AbortSignal,
  options?: { search?: string; maxResults?: number },
) {
  const qs = toQuery({
    ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
    ...(options?.search ? { search: options.search } : {}),
    ...(options?.maxResults ? { maxResults: options.maxResults } : {}),
  });
  return api.get<NearbyTaskersResponse>(`/api/taskers/nearby${qs}`, { signal });
}

export interface CreateTaskPayload {
  title: string;
  description: string;
  mainCategory: string; // a Category id whose parentCategory is null
  categories: string[]; // subcategory Category ids belonging to mainCategory
  budget: number;
  deadline?: string; // YYYY-MM-DD, future Nigeria calendar date
  isBiddingEnabled?: boolean;
  tags?: string[];
  location?: { latitude?: number; longitude?: number; address?: string; city?: string; state?: string };
  university?: string;
}

/**
 * Create a task. Without images it's a plain JSON body (the backend's
 * `parseField` passes non-strings through); with images it's multipart/form-data
 * (complex fields JSON-stringified, files under the `images` field, ≤5).
 * Location/university fall back to the poster's profile when omitted.
 */
export function createTask(payload: CreateTaskPayload, images?: PickedImage[]) {
  payload = { ...payload, description: requireTaskDescription(payload.description) };
  payload = { ...payload, ...(payload.deadline ? { deadline: taskDeadlineDate(payload.deadline)! } : {}) };
  if (!images || images.length === 0) {
    return api.post<{ status: string; message: string; task: Task }>('/api/tasks', payload);
  }

  const form = new FormData();
  form.append('title', payload.title);
  form.append('description', payload.description);
  form.append('mainCategory', payload.mainCategory);
  form.append('categories', JSON.stringify(payload.categories));
  form.append('budget', String(payload.budget));
  if (payload.deadline) form.append('deadline', payload.deadline);
  if (payload.isBiddingEnabled != null) form.append('isBiddingEnabled', String(payload.isBiddingEnabled));
  if (payload.tags) form.append('tags', JSON.stringify(payload.tags));
  if (payload.location) form.append('location', JSON.stringify(payload.location));
  if (payload.university) form.append('university', payload.university);
  for (const img of images.slice(0, 5)) {
    form.append('images', { uri: img.uri, name: img.name, type: img.type } as unknown as Blob);
  }
  return api.post<{ status: string; message: string; task: Task }>('/api/tasks', form);
}

export interface RatePayload {
  rating: number; // 1-5
  reviewText?: string;
}

/** Rate a completed task (once). Owner-only. */
export function rateTask(id: string, payload: RatePayload) {
  return api.post<{ status: string; message: string; data: { task: Task; averageRating: number } }>(
    `/api/tasks/${id}/rate`,
    payload,
  );
}

/**
 * Rate the client on a completed task (once). Assigned-tasker only — the
 * reverse of `rateTask`. There's no tasker UI in this app yet, so this backs a
 * future tasker surface; the reviews it creates surface in the client's
 * "About you" tab via `getReviewsAboutMe`.
 */
export function rateClient(id: string, payload: RatePayload) {
  return api.post<{ status: string; message: string; data: { averageRating: number } }>(
    `/api/tasks/${id}/rate-client`,
    payload,
  );
}

/** A review a tasker left about the signed-in client (the "About you" tab). */
export interface ClientReview {
  _id: string;
  rating: number;
  reviewText: string;
  ratedAt: string | null;
  tasker: TaskTaskerRef | null;
  category: string | null;
}

export interface ReviewsAboutMeResponse {
  status: string;
  count: number;
  reviews: ClientReview[];
}

/** Reviews taskers have left about the signed-in client. */
export function getReviewsAboutMe(signal?: AbortSignal) {
  return api.get<ReviewsAboutMeResponse>('/api/tasks/user/reviews', { signal });
}

/** Reviews of the current role: received by taskers, given by clients. */
export interface MyRoleReview {
  taskId: string;
  taskTitle: string;
  taskCategory: string | null;
  rating: number;
  reviewText: string;
  ratedAt: string | null;
  person: { fullName?: string; profilePicture?: string | null } | null;
}

export interface MyRoleReviewsResponse {
  status: string;
  data: { mode: 'about-you' | 'you-gave'; reviews: MyRoleReview[] };
}

export function getMyRoleReviews(signal?: AbortSignal) {
  return api.get<MyRoleReviewsResponse>('/api/taskers/reviews/me', { signal });
}

/** Change a task's status as the owner (e.g. cancel an open/assigned task). */
export function changeTaskStatus(id: string, status: TaskStatus, cancellationReason?: string) {
  return api.patch<{ status: string; message: string; task: Task }>(
    `/api/tasks/${id}/status`,
    { status, ...(cancellationReason ? { cancellationReason } : {}) },
  );
}

/* ------------------------------------------------------------------ *
 * Tasker side — `protectTasker`
 * ------------------------------------------------------------------ */

/** Whether the tasker can still apply, and on what terms. Feed-only. */
export interface TaskApplicationInfo {
  canApply: boolean;
  applicationMode: 'bidding' | 'fixed';
  /** Ready-made button label: "Place Bid" or "Apply for Task". */
  applicationLabel: string;
  /** False for fixed-price tasks — don't show an amount field. */
  priceEditable: boolean;
  /** The amount that will be used when `priceEditable` is false. */
  fixedPrice: number | null;
}

export interface TaskerBidInfo {
  hasBid: boolean;
  amount?: number;
  bidType?: 'custom' | 'fixed' | 'invitation' | 'invite';
  invitedByUser?: boolean;
  taskerConfirmed?: boolean;
  status?: 'pending' | 'accepted' | 'rejected' | 'cancelled';
}

/** A feed task carries the tasker's own bid state alongside the task. */
export interface TaskerFeedTask extends Task {
  taskerBidInfo: TaskerBidInfo;
  applicationInfo: TaskApplicationInfo;
}

export interface TaskerFeedResponse {
  status: string;
  message: string;
  tasks: TaskerFeedTask[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalTasks: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
    tasksPerPage: number;
    nextCursor: string | null;
  };
}

/**
 * Open tasks matching the tasker's categories.
 *
 * Two things worth knowing before rendering an empty state:
 *  - **No categories set → an empty list, not an error.** The backend returns
 *    200 with `message: "No categories set…"`. Send the tasker to
 *    `/tasker-services` rather than showing "no tasks nearby".
 *  - Task location is shown for bidding decisions, not used to hide matches.
 */
export async function getTaskerFeed(
  params: { limit?: number; cursor?: string; maxDistance?: number; biddingOnly?: boolean } = {},
  signal?: AbortSignal,
) {
  const visited = new Set<string>();
  let cursor = params.cursor;
  while (true) {
    if (cursor) visited.add(cursor);
    const result = await api.get<TaskerFeedResponse>(`/api/tasks/tasker/feed${toQuery({ ...params, cursor })}`, { signal });
    const tasks = result.tasks.filter((task) => taskIsAvailable(task));
    const next = result.pagination?.hasNextPage ? result.pagination.nextCursor : null;
    if (tasks.length || !next || visited.has(next)) return { ...result, tasks };
    // A page of expired legacy tasks must not conceal available jobs further on.
    cursor = next;
  }
}

/** Tasks assigned to the signed-in tasker. `status` filters to one bucket. */
export function getTaskerTasks(params: TaskListParams = {}, signal?: AbortSignal) {
  return taskHistoryPages('/api/tasks/tasker/tasks', params, signal);
}

/**
 * Start an assigned task (`assigned → in-progress`).
 *
 * The backend notifies the poster when work begins.
 */
export function startTaskerTask(id: string) {
  return api.patch<{ status: string; message: string; task: Task }>(
    `/api/tasks/${id}/status/tasker`,
    { status: 'in-progress' },
  );
}

/**
 * Submit completed work (`in-progress → awaiting-confirmation`). Escrow remains
 * held until the poster reviews and confirms the submission.
 */
export function submitTaskerCompletion(id: string, note = '', attachments: PickedImage[] = []) {
  if (attachments.length === 0) {
    return api.patch<{ status: string; message: string; task: Task }>(
      `/api/tasks/${id}/status/tasker`,
      { status: 'awaiting-confirmation', note: note.trim() },
    );
  }

  const form = new FormData();
  form.append('status', 'awaiting-confirmation');
  form.append('note', note.trim());
  for (const attachment of attachments.slice(0, 5)) {
    form.append(
      'attachments',
      { uri: attachment.uri, name: attachment.name, type: attachment.type } as unknown as Blob,
    );
  }
  return api.patch<{ status: string; message: string; task: Task }>(
    `/api/tasks/${id}/status/tasker`,
    form,
  );
}

export interface TaskerPerformance {
  summary: { totalEarnings: number; todayEarnings: number; walletBalance: number; jobsCompleted: number };
  kpis: {
    jobsCompleted: number;
    acceptanceRate: number;
    bidsPlaced: number;
    completionRate: number;
    averageRating: number;
    repeatUsers: number;
    profileViews: number;
  };
  insights: string[];
}

export function getTaskerPerformance(signal?: AbortSignal) {
  return api.get<{ status: string; data: TaskerPerformance }>('/api/taskers/performance', { signal });
}

/** Poster confirmation is the only client action that releases held escrow. */
export function confirmTaskCompletion(id: string) {
  return api.patch<{ status: string; message: string; task: Task }>(
    `/api/tasks/${id}/status`,
    { status: 'completed' },
  );
}

/**
 * Delete a task. Owner-only, and refused (400) once the task is `in-progress`
 * or `completed` — cancel those instead.
 */
export function deleteTask(id: string) {
  return api.delete<{ status: string; message: string }>(`/api/tasks/${id}`);
}

export async function reopenTask(id: string, deadline?: string) {
  const { task } = await getTaskById(id);
  if (task.status !== 'closed') throw new Error('Only closed tasks can be reopened. Refresh the task to check whether closing has finished.');
  if (!canReopenTask(task)) throw new Error('The 30-day reopening period has ended. Please post a new task.');
  // An expired legacy task may still hold its original escrow. Updating its
  // deadline reopens it without reserving the budget a second time.
  deadline = taskDeadlineDate(deadline) || undefined;
  if (typeof task.biddingClosed !== 'boolean' && task.serverStatus === 'open') return api.put<{ status: string; message: string; task: Task }>(`/api/tasks/${id}`, { deadline: deadline || null });
  return api.post<{ status: string; message: string; task: Task }>(`/api/tasks/${id}/reopen`, { deadline: deadline || null });
}

export interface CompletionCodeResponse {
  status: string;
  data: { taskId: string; completionCode: string };
}

/**
 * The 6-digit code the task poster reads out to the tasker on completion.
 *
 * Owner-only, and **only available while the task is `in-progress`** (400
 * otherwise) — the code is generated when the tasker starts work. The tasker
 * submits it via `PATCH /api/tasks/:id/status/tasker` to release escrow, so
 * this is the client's half of the hand-off, not a completion action itself.
 */
export function getCompletionCode(id: string, signal?: AbortSignal) {
  return api.get<CompletionCodeResponse>(`/api/tasks/${id}/completion-code`, { signal });
}

// ---- View mappers ----

const NAIRA = '₦';

/** `1000` -> `₦1,000` (manual grouping — avoids Hermes Intl gaps). */
export function formatNaira(amount: number): string {
  const n = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${NAIRA}${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** ISO date -> `18 May`. Empty string when absent/invalid. */
export function formatShortDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** ISO date -> `May 10, 2026`. Empty string when absent/invalid. */
export function formatLongDate(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${MONTHS_LONG[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/**
 * ISO date -> `2 days ago`, `Just now`, `3 weeks ago`. Falls back to
 * `formatLongDate` past ~30 days so old items stay precise.
 */
export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';

  const seconds = Math.floor((Date.now() - then) / 1000);
  if (seconds < 60) return 'Just now';

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'min' : 'mins'} ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;

  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`;

  const weeks = Math.floor(days / 7);
  if (days < 30) return `${weeks} ${weeks === 1 ? 'week' : 'weeks'} ago`;

  return formatLongDate(iso);
}

/** Human label for a task status (e.g. for the detail header badge). */
export function statusLabel(status: TaskStatus): string {
  switch (status) {
    case 'open':
      return 'Open';
    case 'assigned':
      return 'Assigned';
    case 'in-progress':
      return 'In Progress';
    case 'awaiting-confirmation':
      return 'Awaiting Confirmation';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'closed':
      return 'Closed';
    default:
      return status;
  }
}

/** Full name of a populated tasker ref, e.g. `Chioma A.` */
function taskerName(t?: TaskTaskerRef | TaskBidTaskerRef | null): string {
  if (!t) return 'Tasker';
  const first = t.firstName?.trim() ?? '';
  const lastInitial = t.lastName?.trim()?.[0];
  return [first, lastInitial ? `${lastInitial}.` : ''].filter(Boolean).join(' ') || 'Tasker';
}

function categoryName(cat?: CategoryRef | string | null): string {
  if (!cat || typeof cat === 'string') return '';
  return (cat.name || cat.displayName || '').toLowerCase();
}

export { isUrgent } from '@/lib/task-urgency';

function toBadges(task: Task): BadgeKind[] {
  const name = categoryName(task.mainCategory);
  const badges: BadgeKind[] = [];
  if (name.includes('campus')) badges.push('campus');
  else if (name.includes('errand')) badges.push('errand');
  else badges.push('local');

  if (isUrgent(task)) badges.push('urgent');

  return badges;
}

export function locationLabel(task: Task): string {
  return taskLocationLabel(task);
}

/** Adapt a backend task onto the `TaskCard` view model used across the app. */
export function taskToCard(task: Task): TaskCardModel {
  const bids = task.bidCount ?? 0;
  return {
    badges: toBadges(task),
    categoryLabel: taskCategoryLabel(task),
    biddingNotice: biddingNotice(task, true),
    urgency: task,
    price: formatNaira(task.budget),
    title: task.title,
    bids: `${bids} ${bids === 1 ? 'Bid' : 'Bids'}`,
    location: locationLabel(task),
    date: task.deadline ? `Bids close ${taskDeadlineLabel(task.deadline)}` : 'No bidding deadline',
  };
}

/** Adapt a backend task onto the `InProgressTaskCard` view model. */
export function taskToInProgressCard(task: Task): InProgressTaskModel {
  const awaiting = task.status === 'awaiting-confirmation';
  return {
    id: task._id,
    status: awaiting ? 'awaiting_payment' : 'in_progress',
    price: formatNaira(task.budget),
    title: task.title,
    location: locationLabel(task),
    date: `Posted ${formatShortDate(task.createdAt)}`,
  };
}

/**
 * Adapt a backend task onto the `CompletedTaskCard` view model.
 * `rating` reflects the review the user left; `jobs` isn't returned by the
 * list endpoint, so it's left at 0 and the card hides it when absent.
 */
export function taskToCompletedCard(task: Task): CompletedTaskModel {
  const t = task.assignedTasker;
  return {
    id: task._id,
    completedAt: formatLongDate(task.completedAt || task.ratedAt || task.updatedAt),
    price: formatNaira(task.budget),
    title: task.title,
    tasker: {
      name: taskerName(t),
      avatar: t?.profilePicture || '',
      rating: task.rating ?? 0,
      jobs: 0,
    },
    reviewStatus: task.rating != null ? 'reviewed' : 'none',
  };
}

/** Statuses that count as "active" (not finished or cancelled). */
export const ACTIVE_TASK_STATUSES: TaskStatus[] = [
  'open',
  'assigned',
  'in-progress',
  'awaiting-confirmation',
];

export function isActiveTask(task: Task): boolean {
  return ACTIVE_TASK_STATUSES.includes(task.status);
}
