import { nextTaskExpiryDelay } from '@/lib/task-deadline';
// React Query hooks + query keys for the TaskHub API.

import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';

import { getCategories } from './categories';
import { getChatNotifications, getConversations, getMessages } from './chat';
import { getNotifications } from './notifications';
import { getBlockedUsers } from './blocks';
import { getSavedTaskers } from './saved-taskers';
import { getKycStatus } from './kyc';
import { getUniversities } from './universities';
import { getVerificationStatus } from '@/lib/auth/auth-api';
import { useAuth } from '@/lib/auth/auth-context';
import {
  getBanks,
  getTaskerBalance,
  getTaskerBankAccount,
  getSavedBankAccounts,
  getTaskerTransactions,
  getWalletBalance,
  getWalletTransactions,
  getWithdrawalHistory,
  type WalletTransactionPurpose,
} from './wallet';
import { getBidPaymentSummary, getTaskerBids, type BidStatus } from './bids';
import {
  getCompletionCode,
  getNearbyTaskers,
  getTaskerDirectory,
  getReviewsAboutMe,
  getMyRoleReviews,
  getTaskById,
  getTaskerById,
  getTaskerReviews,
  getTaskMatches,
  getTasks,
  getTaskerFeed,
  getTaskerPerformance,
  getTaskerTasks,
  getUserTasks,
  type Task,
  type TaskListParams,
  type TaskStatus,
} from './tasks';

export const queryKeys = {
  userTasks: (params?: TaskListParams) => ['tasks', 'user', params ?? {}] as const,
  tasks: (params?: TaskListParams) => ['tasks', 'all', params ?? {}] as const,
  task: (id: string) => ['tasks', 'detail', id] as const,
  taskMatches: (id: string) => ['tasks', 'matches', id] as const,
  nearbyTaskers: (coords?: { latitude: number; longitude: number }) =>
    coords
      ? ['taskers', 'nearby', coords.latitude, coords.longitude] as const
      : ['taskers', 'nearby'] as const,
  tasker: (id: string) => ['taskers', 'detail', id] as const,
  taskerReviews: (id: string) => ['taskers', 'reviews', id] as const,
  reviewsAboutMe: () => ['reviews', 'about-me'] as const,
  myRoleReviews: (role: string) => ['reviews', 'my-role', role] as const,
  categories: () => ['categories'] as const,
  savedTaskers: () => ['saved-taskers'] as const,
  blockedUsers: () => ['blocked-users'] as const,
  notifications: () => ['notifications'] as const,
  conversations: () => ['chat', 'conversations'] as const,
  messages: (id: string) => ['chat', 'messages', id] as const,
  chatUnread: () => ['chat', 'unread'] as const,
  walletBalance: () => ['wallet', 'balance'] as const,
  walletTransactions: () => ['wallet', 'transactions'] as const,
  walletTransactionsPaged: (purpose?: WalletTransactionPurpose) =>
    ['wallet', 'transactions', 'paged', purpose ?? 'all'] as const,
  universities: () => ['universities'] as const,
  verificationStatus: () => ['verification-status'] as const,
  kycStatus: () => ['kyc', 'status'] as const,
  banks: () => ['wallet', 'banks'] as const,
  taskerBankAccount: () => ['wallet', 'tasker', 'bank-account'] as const,
  taskerWithdrawals: () => ['wallet', 'tasker', 'withdrawals'] as const,
  savedBankAccounts: () => ['wallet', 'tasker', 'saved-banks'] as const,
  paymentSummary: (bidId: string) => ['bids', 'payment-summary', bidId] as const,
  completionCode: (taskId: string) => ['tasks', 'completion-code', taskId] as const,
  // Tasker side
  taskerFeed: () => ['tasks', 'tasker', 'feed'] as const,
  taskerTasks: (status?: TaskStatus) => ['tasks', 'tasker', 'assigned', status ?? 'all'] as const,
  taskerBids: (status?: BidStatus) => ['bids', 'tasker', status ?? 'all'] as const,
  taskerBalance: () => ['wallet', 'tasker', 'balance'] as const,
  taskerTransactions: () => ['wallet', 'tasker', 'transactions'] as const,
  taskerPerformance: () => ['taskers', 'performance'] as const,
};

/** Tasks posted by the signed-in user. */
export function useUserTasks(params?: TaskListParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.userTasks(params),
    refetchInterval: (query: { state: { data: unknown } }) => nextTaskExpiryDelay(query.state.data),
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => getUserTasks(params, signal),
    enabled,
  });
}

/**
 * User tasks across several statuses (e.g. the "In progress" tab spans
 * assigned, in-progress and awaiting-confirmation work. Runs one query per
 * status and deduplicates cache transitions. Returns combined loading/error flags.
 */
export function useUserTasksByStatuses(statuses: TaskStatus[], enabled = true) {
  const results = useQueries({
    queries: statuses.map((status) => ({
      queryKey: queryKeys.userTasks({ status }),
    refetchInterval: (query: { state: { data: unknown } }) => nextTaskExpiryDelay(query.state.data),
    refetchOnWindowFocus: 'always',
      queryFn: ({ signal }: { signal: AbortSignal }) => getUserTasks({ status }, signal),
      enabled,
    })),
  });

  const tasks: Task[] = [...new Map(results.flatMap((r) => r.data?.tasks ?? []).map((task) => [task._id, task])).values()];
  return {
    tasks,
    isLoading: results.some((r) => r.isLoading),
    isError: results.some((r) => r.isError),
    isRefetching: results.some((r) => r.isRefetching),
    refetch: () => results.forEach((r) => r.refetch()),
  };
}

/** Public list of open tasks. */
export function useTasks(params?: TaskListParams) {
  return useQuery({
    queryKey: queryKeys.tasks(params),
    refetchInterval: (query: { state: { data: unknown } }) => nextTaskExpiryDelay(query.state.data),
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => getTasks(params, signal),
  });
}

/** Single task detail (includes bids when the caller owns the task). */
export function useTask(id?: string) {
  return useQuery({
    staleTime: 0,
    queryKey: queryKeys.task(id ?? ''),
    refetchInterval: (query: { state: { data: unknown } }) => nextTaskExpiryDelay(query.state.data),
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => getTaskById(id as string, signal),
    enabled: Boolean(id),
  });
}

/** Smart-match taskers for a task (owner-only). */
export function useTaskMatches(id?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskMatches(id ?? ''),
    queryFn: ({ signal }) => getTaskMatches(id as string, signal),
    enabled: Boolean(id) && enabled,
  });
}

/** A single tasker's public profile. */
export function useTasker(id?: string) {
  return useQuery({
    queryKey: queryKeys.tasker(id ?? ''),
    queryFn: ({ signal }) => getTaskerById(id as string, signal),
    enabled: Boolean(id),
  });
}

/** Reviews clients left about a tasker. */
export function useTaskerReviews(id?: string, page = 1, enabled = true) {
  return useQuery({
    queryKey: [...queryKeys.taskerReviews(id ?? ''), page],
    queryFn: ({ signal }) => getTaskerReviews(id as string, page, signal),
    enabled: Boolean(id) && enabled,
  });
}

/** Top taskers near the user (falls back to top-rated). Backs the home carousel. */
export function useNearbyTaskers(coords?: { latitude: number; longitude: number }, options?: { search?: string; maxResults?: number }) {
  return useQuery({
    queryKey: [...queryKeys.nearbyTaskers(coords), options?.search ?? '', options?.maxResults ?? 6],
    queryFn: ({ signal }) => getNearbyTaskers(coords, signal, options),
    staleTime: 5 * 60 * 1000,
  });
}

export function useTaskerDirectory(filters: { search: string; category: string; university: string; minRating: number; sort: string }) {
  return useInfiniteQuery({
    queryKey: ['tasker-directory', filters],
    queryFn: ({ pageParam, signal }) => getTaskerDirectory({ ...filters, page: pageParam }, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.pagination.page < lastPage.pagination.totalPages
      ? lastPage.pagination.page + 1 : undefined,
    staleTime: 5 * 60 * 1000,
  });
}

/** Reviews taskers have left about the signed-in client (the "About you" tab). */
export function useReviewsAboutMe(enabled = true) {
  return useQuery({
    queryKey: queryKeys.reviewsAboutMe(),
    queryFn: ({ signal }) => getReviewsAboutMe(signal),
    enabled,
  });
}

export function useMyRoleReviews(role: 'user' | 'tasker' | null, enabled = true) {
  return useQuery({
    queryKey: queryKeys.myRoleReviews(role ?? 'none'),
    queryFn: ({ signal }) => getMyRoleReviews(signal),
    enabled: Boolean(role) && enabled,
  });
}

/**
 * Cost breakdown for accepting a bid. Never cached across mounts: it embeds the
 * live wallet balance, and a stale `sufficientBalance` would show the user a
 * "Pay" button the backend then rejects.
 */
export function usePaymentSummary(bidId?: string) {
  return useQuery({
    refetchOnWindowFocus: 'always',
    queryKey: queryKeys.paymentSummary(bidId ?? ''),
    queryFn: ({ signal }) => getBidPaymentSummary(bidId as string, signal),
    enabled: Boolean(bidId),
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * The completion code for an in-progress task. The backend 400s for any other
 * status, so this only runs once the task is actually in progress.
 */
export function useCompletionCode(taskId?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.completionCode(taskId ?? ''),
    queryFn: ({ signal }) => getCompletionCode(taskId as string, signal),
    enabled: Boolean(taskId) && enabled,
    retry: false,
  });
}

/** Every active university. Public, unpaginated, and effectively static. */
export function useUniversities() {
  return useQuery({
    queryKey: queryKeys.universities(),
    queryFn: ({ signal }) => getUniversities(signal),
    staleTime: 30 * 60 * 1000,
  });
}

/** KYC state for the signed-in account (one flag covers face + NIN). */
export function useVerificationStatus() {
  const { accountType } = useAuth();
  return useQuery({
    // Tasker feature gates share the authoritative KYC cache with the result screen.
    queryKey: accountType === 'tasker' ? queryKeys.kycStatus() : queryKeys.verificationStatus(),
    queryFn: async ({ signal }) => accountType === 'tasker' ? getKycStatus(signal) : getVerificationStatus(signal),
    enabled: !!accountType,
    staleTime: 60 * 1000,
    retry: false,
  });
}

/**
 * Detail of the latest KYC record — decision, rejection reasons, masked NIN.
 * Pair the provider record with
 * `useVerificationStatus`, which reads the account flag.
 */
export function useKycStatus() {
  return useQuery({
    queryKey: queryKeys.kycStatus(),
    queryFn: ({ signal }) => getKycStatus(signal),
    // The capture screen owns the bounded post-submission result check.
    refetchInterval: false,
    retry: false,
    staleTime: 30 * 1000,
  });
}

/** Bank list from the payment gateway. Effectively static within a session. */
export function useBanks(enabled = true) {
  return useQuery({
    queryKey: queryKeys.banks(),
    queryFn: ({ signal }) => getBanks(signal),
    enabled,
    staleTime: 60 * 60 * 1000,
  });
}

/**
 * The signed-in tasker's payout account (`null` when unset).
 * Tasker-only — pass `enabled: false` for client accounts, which get a 404.
 */
export function useTaskerBankAccount(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskerBankAccount(),
    queryFn: ({ signal }) => getTaskerBankAccount(signal),
    enabled,
    retry: false,
  });
}

/** All categories (main + sub). Cached longer — they rarely change. */
export function useCategories() {
  const { accountType, user } = useAuth();
  return useQuery({
    queryKey: [...queryKeys.categories(), accountType ?? 'guest', user?._id],
    queryFn: ({ signal }) => getCategories(signal),
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * The user's bookmarked taskers. Backs both the Saved Taskers screen and the
 * "Saved" tile on the profile, so it stays live across save/unsave mutations.
 */
export function useSavedTaskers() {
  return useQuery({
    queryKey: queryKeys.savedTaskers(),
    queryFn: ({ signal }) => getSavedTaskers(signal),
  });
}

/** Accounts the signed-in user has blocked. */
export function useBlockedUsers() {
  return useQuery({
    queryKey: queryKeys.blockedUsers(),
    queryFn: ({ signal }) => getBlockedUsers(signal),
  });
}

/** The signed-in account's notifications (+ unread count). */
export function useNotifications() {
  return useQuery({
    queryKey: queryKeys.notifications(),
    queryFn: ({ signal }) => getNotifications(signal),
  });
}

/** Paginated conversation inbox. Search is performed by the server. */
export function useConversations(search = '') {
  return useInfiniteQuery({
    queryKey: [...queryKeys.conversations(), search],
    queryFn: ({ pageParam, signal }) => getConversations({ page: pageParam, search }, signal),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.currentPage < lastPage.totalPages
      ? lastPage.currentPage + 1
      : undefined,
    refetchInterval: 10_000,
  });
}

/** Messages in a conversation. Polls while the thread is open (near real-time). */
export function useMessages(conversationId?: string) {
  return useQuery({
    queryKey: queryKeys.messages(conversationId ?? ''),
    queryFn: ({ signal }) => getMessages(conversationId as string, { limit: 50 }, signal),
    enabled: Boolean(conversationId),
    refetchInterval: 5_000,
  });
}

/** Total unread messages across conversations — drives the Messages tab badge. */
export function useChatUnreadCount(): number {
  const { data } = useQuery({
    queryKey: queryKeys.chatUnread(),
    queryFn: ({ signal }) => getChatNotifications(signal),
    refetchInterval: 15_000,
  });
  return data?.data?.unreadCount ?? 0;
}

/** The user's wallet balance (+ escrow). */
export function useWalletBalance(enabled = true) {
  return useQuery({
    queryKey: queryKeys.walletBalance(),
    queryFn: ({ signal }) => getWalletBalance(signal),
    enabled,
  });
}

/** The user's wallet transaction history. First page only — backs the wallet screen. */
export function useWalletTransactions(enabled = true) {
  return useQuery({
    queryKey: queryKeys.walletTransactions(),
    queryFn: ({ signal }) => getWalletTransactions({ limit: 20 }, signal),
    enabled,
  });
}

/**
 * Paged transaction history for the dedicated history screen.
 *
 * `purpose` is applied **server-side**, so filtering stays correct across pages
 * — which client-side filtering of a single page would not be. The backend has
 * no `status` filter, so there's deliberately no "Failed"-only view here; the
 * per-row status pill carries that instead.
 */
export function useWalletTransactionsPaged(
  purpose?: WalletTransactionPurpose,
  enabled = true,
) {
  return useInfiniteQuery({
    queryKey: queryKeys.walletTransactionsPaged(purpose),
    queryFn: ({ pageParam, signal }) =>
      getWalletTransactions({ page: pageParam, limit: 20, purpose }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.currentPage < last.totalPages ? last.currentPage + 1 : undefined,
    enabled,
  });
}

/* ------------------------------------------------------------------ *
 * Tasker side
 *
 * Every hook below hits a `protectTasker` route and 401s for a user token, so
 * each takes an `enabled` flag rather than guessing — callers pass
 * `accountType === 'tasker'`.
 * ------------------------------------------------------------------ */

/**
 * Open tasks matching the tasker's categories, paged by cursor.
 *
 * `hasNextPage` comes from the server so the client does not guess whether
 * another page of category-matched tasks is available.
 */
export function useTaskerFeed(enabled = true) {
  return useInfiniteQuery({
    queryKey: queryKeys.taskerFeed(),
    refetchInterval: (query: { state: { data: unknown } }) => nextTaskExpiryDelay(query.state.data),
    refetchOnWindowFocus: 'always',
    queryFn: ({ pageParam, signal }) =>
      getTaskerFeed({ limit: 10, cursor: pageParam as string | undefined }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.pagination.hasNextPage ? (last.pagination.nextCursor ?? undefined) : undefined,
    enabled,
  });
}

/** Tasks assigned to the signed-in tasker, optionally filtered to one status. */
export function useTaskerTasks(status?: TaskStatus, enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskerTasks(status),
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => getTaskerTasks({ status, limit: 50 }, signal),
    enabled,
  });
}

/** The tasker's own bids — covers both "bids sent" and incoming hire requests. */
export function useTaskerBids(status?: BidStatus, enabled = true) {
  return useQuery({
    staleTime: 0,
    queryKey: queryKeys.taskerBids(status),
    refetchInterval: (query: { state: { data: unknown } }) => nextTaskExpiryDelay(query.state.data),
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => getTaskerBids({ status, limit: 50 }, signal),
    enabled,
  });
}

/** Tasker wallet balance. Separate endpoint and shape from the user's. */
export function useTaskerBalance(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskerBalance(),
    queryFn: ({ signal }) => getTaskerBalance(signal),
    enabled,
  });
}

/** Tasker earnings history. No purpose filter exists on this side. */
export function useTaskerTransactions(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskerTransactions(),
    queryFn: ({ signal }) => getTaskerTransactions({ limit: 50 }, signal),
    enabled,
  });
}

export function useSavedBankAccounts(enabled = true) {
  return useQuery({
    queryKey: queryKeys.savedBankAccounts(),
    queryFn: ({ signal }) => getSavedBankAccounts(signal),
    enabled,
    retry: false,
  });
}

export function useTaskerWithdrawals(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskerWithdrawals(),
    queryFn: ({ signal }) => getWithdrawalHistory(signal),
    enabled,
    retry: false,
  });
}

export function useInfiniteMessages(conversationId?: string) {
  return useInfiniteQuery({
    queryKey: [...queryKeys.messages(conversationId ?? ''), 'infinite'],
    queryFn: ({ pageParam, signal }) =>
      getMessages(conversationId as string, { limit: 30, before: pageParam as string | undefined }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) =>
      last.hasMore && last.messages.length > 0
        ? last.messages[0]?.createdAt
        : undefined,
    enabled: Boolean(conversationId),
    refetchInterval: 5_000,
  });
}

export function useTaskerPerformance(enabled = true) {
  return useQuery({
    queryKey: queryKeys.taskerPerformance(),
    queryFn: ({ signal }) => getTaskerPerformance(signal),
    enabled,
  });
}

/**
 * Paged tasker earnings for the history screen. The tasker endpoint has no
 * `?purpose=` filter, so there is deliberately no filter parameter here — the
 * screen hides the filter control for taskers rather than offering one that
 * the server would ignore.
 */
export function useTaskerTransactionsPaged(enabled = true) {
  return useInfiniteQuery({
    queryKey: [...queryKeys.taskerTransactions(), 'paged'],
    queryFn: ({ pageParam, signal }) =>
      getTaskerTransactions({ page: pageParam, limit: 20 }, signal),
    initialPageParam: 1,
    getNextPageParam: (last) =>
      last.currentPage < last.totalPages ? last.currentPage + 1 : undefined,
    enabled,
  });
}
