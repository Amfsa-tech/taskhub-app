import { CANCELLATION_REASONS, cancellationReasonValue, cancellationMessage, canCancelTask, canDeleteTask, cancellationReasonLabel } from '@/lib/task-cancellation';
import { showTaskActionError } from '@/lib/task-identity-alert';
import { taskPosterId } from '@/lib/task-content';
import { TaskExtras } from '@/components/taskhub/task-extras';
import { confirmHireInData } from '@/lib/task-lifecycle';
import { UrgentBadge } from '@/components/taskhub/urgent-badge';
import { canReopenTask, taskIsAvailable, canSelectOffer, biddingNotice, taskDeadlineLabel } from '@/lib/task-deadline';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router, useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { CalendarOverlay } from '@/components/taskhub/calendar-overlay';
import { useAuth } from '@/lib/auth/auth-context';

import ArrowLeft from '@/assets/icons/arrow-left.svg';
import Clock from '@/assets/icons/clock.svg';
import MapPin from '@/assets/icons/map-pin.svg';
import RatingDot from '@/assets/icons/rating-dot.svg';
import Shield from '@/assets/icons/shield.svg';
import Star from '@/assets/icons/star.svg';
import { InviteToBidModal } from '@/components/taskhub/invite-to-bid-modal';
import { ReadyToHireModal } from '@/components/taskhub/ready-to-hire-modal';
import { TaskActionsModal } from '@/components/taskhub/task-actions-modal';
import {
  createBid,
  deleteBid,
  inviteTasker,
  respondToHireRequest,
  sendHireRequest,
  updateBid,
} from '@/lib/api/bids';
import { createOrGetConversation } from '@/lib/api/chat';
import { handleTaskFundingError } from '@/lib/task-funding-prompt';
import { priceOutsideLimits } from '@/lib/price-guidance';
import { PaymentSecuredBadge } from '@/components/taskhub/payment-secured-badge';
import { queryKeys, useTask, useTaskMatches, useTaskerBids } from '@/lib/api/queries';
import {
  changeTaskStatus,
  deleteTask,
  reopenTask,
  formatNaira,
  formatRelativeTime,
  locationLabel,
  statusLabel,
  type TaskBid,
  type TaskerMatch,
  type TaskStatus,
} from '@/lib/api/tasks';

const SHIELD_IMAGE = require('@/assets/images/3d-shield.png');

type HireContext =
  | { kind: 'accept'; bidId: string; name: string; avatar: string; price: string }
  | { kind: 'hire'; taskerId: string; name: string; avatar: string; price: string; amount: number };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const COLORS = {
  canvas: '#f9f9fb',
  surface: '#ffffff',
  sunken: '#f2f2f7',
  brand: '#6c3bff',
  brandStrong: '#4621c0',
  pillBg: '#f3eeff',
  successBg: '#edfaf3',
  successText: '#0d6639',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
};

const STATUS_COLORS: Record<TaskStatus, { bg: string; text: string }> = {
  open: { bg: '#edfaf3', text: '#0d6639' },
  assigned: { bg: '#eff6ff', text: '#1d4ed8' },
  'in-progress': { bg: '#eff6ff', text: '#1d4ed8' },
  'awaiting-confirmation': { bg: '#fffbea', text: '#b45309' },
  completed: { bg: '#edfaf3', text: '#0d6639' },
  cancelled: { bg: '#fff1f1', text: '#b01515' },
  closed: { bg: '#fff1f1', text: '#b01515' },
};

type Match = {
  id: string;
  name: string;
  rating: string;
  jobs: string;
  distance: string;
  tags: string[];
  avatar: string;
};

type BidView = {
  id: string;
  /** The bidding tasker's id — distinct from the bid's own id. */
  taskerId: string;
  name: string;
  price: string;
  rating: string;
  message: string;
  avatar: string;
  status: TaskBid['status'];
  isHireRequest: boolean;
  taskerConfirmed: boolean;
};

/** `Chioma`, `Amara` -> `Chioma A.` */
function shortName(first?: string, last?: string): string {
  const f = first?.trim() ?? '';
  const li = last?.trim()?.[0];
  return [f, li ? `${li}.` : ''].filter(Boolean).join(' ') || 'Tasker';
}

function matchToView(m: TaskerMatch): Match {
  return {
    id: m._id,
    name: shortName(m.firstName, m.lastName),
    rating: (m.averageRating ?? 0) > 0 ? m.averageRating!.toFixed(1) : 'New',
    jobs: m.completedJobs ? `${m.completedJobs} Jobs` : '',
    distance: m.distance != null ? `${m.distance}km` : '',
    tags: m.primaryCategory ? [m.primaryCategory] : [],
    avatar: m.profilePicture || '',
  };
}

function bidToView(b: TaskBid): BidView {
  return {
    id: b._id,
    status: b.status,
    isHireRequest: b.invitedByUser === true || b.bidType === 'invitation' || b.bidType === 'invite',
    taskerConfirmed: b.taskerConfirmed === true,
    taskerId: b.tasker._id,
    name: shortName(b.tasker.firstName, b.tasker.lastName),
    price: formatNaira(b.amount),
    rating: (b.tasker.averageRating ?? 0) > 0 ? b.tasker.averageRating!.toFixed(1) : 'New',
    message: b.message || '',
    avatar: b.tasker.profilePicture || '',
  };
}

function Dot() {
  return <RatingDot width={6} height={6} />;
}

function Avatar({ uri }: { uri: string }) {
  return (
    <View style={styles.avatarWrap}>
      {uri ? <Image source={{ uri }} style={styles.avatar} contentFit="cover" /> : null}
    </View>
  );
}

function MatchedCard({
  match,
  onInvite,
  onHire,
}: {
  match: Match;
  onInvite: () => void;
  onHire: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Avatar uri={match.avatar} />

        <View style={styles.userInfo}>
          <View style={styles.userDetails}>
            <Text style={styles.name}>{match.name}</Text>
          </View>

          <View style={styles.ratingRow}>
            {match.rating ? (
              <View style={styles.ratingItem}>
                <Star width={18} height={18} />
                <Text style={styles.metaText}>{match.rating}</Text>
              </View>
            ) : null}
            {match.jobs ? (
              <>
                <Dot />
                <Text style={styles.metaText}>{match.jobs}</Text>
              </>
            ) : null}
            {match.distance ? (
              <>
                <Dot />
                <Text style={styles.metaText}>{match.distance}</Text>
              </>
            ) : null}
          </View>

          {match.tags.length > 0 ? (
            <View style={styles.tags}>
              {match.tags.map((tag) => (
                <View key={tag} style={styles.pill}>
                  <Text style={styles.pillText}>{tag}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.actions}>
        <Pressable style={[styles.actionButton, styles.secondaryButton]} onPress={onInvite}>
          <Text style={styles.secondaryLabel}>Invite to Bid</Text>
        </Pressable>
        <Pressable style={[styles.actionButton, styles.primaryButton]} onPress={onHire}>
          <Text style={styles.primaryLabel}>Hire Now</Text>
        </Pressable>
      </View>
    </View>
  );
}

function BidCard({
  bid,
  onAccept,
  closed = false,
  onChat,
}: {
  bid: BidView;
  onAccept: () => void;
  closed?: boolean;
  onChat: () => void;
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <Avatar uri={bid.avatar} />

        <View style={styles.userInfo}>
          <View style={styles.userDetails}>
            <Text style={styles.name}>{bid.name}</Text>
            <Text style={styles.name}>{bid.price}</Text>
          </View>

          {bid.rating ? (
            <View style={styles.ratingRow}>
              <View style={styles.ratingItem}>
                <Star width={18} height={18} />
                <Text style={styles.metaText}>{bid.rating}</Text>
              </View>
            </View>
          ) : null}

          {bid.message ? <Text style={styles.bidMessage}>{bid.message}</Text> : null}
        </View>
      </View>

      <View style={styles.bidActions}>
        <Pressable style={[styles.actionButton, styles.secondaryButton]} onPress={onChat}>
          <Text style={styles.secondaryLabel} numberOfLines={1}>
            Chat
          </Text>
        </Pressable>
        <Pressable style={[styles.actionButton, styles.tertiaryButton]} onPress={() => router.push({ pathname: '/tasker-profile', params: { name: bid.name, id: bid.taskerId } })}>
          <Text style={styles.tertiaryLabel} numberOfLines={1}>
            Profile
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button"
          style={[styles.actionButton, styles.primaryButton, (closed || bid.status !== 'pending' || (bid.isHireRequest && !bid.taskerConfirmed)) && { opacity: 0.5 }]} onPress={onAccept} disabled={closed || bid.status !== 'pending' || Boolean(bid.isHireRequest && !bid.taskerConfirmed)} >
          <Text style={styles.primaryLabel} numberOfLines={1}>
            {bid.status !== 'pending' ? bid.status : bid.isHireRequest ? bid.taskerConfirmed ? 'Confirm Hire' : 'Awaiting response' : 'Accept Bid'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

export default function TaskDetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id, tab: initialTab } = useLocalSearchParams<{ id?: string; tab?: string }>();
  const taskQ = useTask(id);
  const task = taskQ.data?.task;
  useEffect(() => {
    if (id && (taskQ.error as { code?: string } | null)?.code === 'USE_LOGISTICS_ENDPOINTS') router.replace({ pathname: '/delivery-details', params: { id } });
  }, [id, taskQ.error, router]);

  const { accountType, user } = useAuth();
  const isTasker = accountType === 'tasker';
  const matchesQ = useTaskMatches(id, !isTasker);

  // Email verification is required before a tasker can bid on or accept a task.
  // Returns false (and prompts) when the account's email is unverified.
  const ensureEmailVerified = (): boolean => {
    if (user && user.isEmailVerified === false) {
      Alert.alert(
        'Verify your email',
        'Please verify your email before accepting tasks.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Verify Email',
            onPress: () =>
              router.push({
                pathname: '/otp',
                params: { email: user.emailAddress, type: accountType ?? 'tasker' },
              }),
          },
        ],
      );
      return false;
    }
    return true;
  };

  const taskerBidsQ = useTaskerBids(undefined, isTasker);
  // The task-specific response takes precedence over paginated cached lists.
  const myBid = isTasker
    ? task?.taskerBidInfo !== undefined
      ? task.taskerBidInfo.hasBid && task.taskerBidInfo._id
        ? { ...(taskerBidsQ.data?.bids ?? []).find((b) => b._id === task.taskerBidInfo?._id), ...task.taskerBidInfo, _id: task.taskerBidInfo._id, amount: task.taskerBidInfo.amount ?? task.budget, status: task.taskerBidInfo.status ?? 'pending', createdAt: task.taskerBidInfo.createdAt ?? task.createdAt }
        : null
      : ((taskerBidsQ.data?.bids ?? []).find((b) => b.task?._id === id) ?? null)
    : null;

  // Derived, not stored: refetching the bids list after a mutation moves the
  // screen between states. Start/complete of assigned work lives in the Jobs
  // tab and track-task, not here — hence no in-progress states.
  type TaskerViewState = 'open' | 'bid_sent' | 'invitation_received' | 'hire_confirmed' | 'closed';
  const taskerState: TaskerViewState = myBid && myBid.status === 'pending' && task?.status === 'open'
    ? myBid.invitedByUser || myBid.bidType === 'invitation' || myBid.bidType === 'invite'
      ? myBid.taskerConfirmed ? 'hire_confirmed' : task && taskIsAvailable(task) ? 'invitation_received' : 'closed'
      : 'bid_sent'
    : !myBid && task && taskIsAvailable(task)
      ? 'open'
      : 'closed';

  const [acceptSheetVisible, setAcceptSheetVisible] = useState(false);
  const [declineSheetVisible, setDeclineSheetVisible] = useState(false);
  const [acceptedSuccessVisible, setAcceptedSuccessVisible] = useState(false);
  const [withdrawModalVisible, setWithdrawModalVisible] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancellationReason, setCancellationReason] = useState<string>('');
  const [customCancellationReason, setCustomCancellationReason] = useState('');
  const [editBidSheetVisible, setEditBidSheetVisible] = useState(false);
  const [bidUpdatedVisible, setBidUpdatedVisible] = useState(false);
  const [taskerActionsVisible, setTaskerActionsVisible] = useState(false);
  const [bidAmountInput, setBidAmountInput] = useState('');
  const [placeBidVisible, setPlaceBidVisible] = useState(false);
  const [bidMessageInput, setBidMessageInput] = useState('');
  const [successDialogType, setSuccessDialogType] = useState<'submitted' | 'updated'>('submitted');

  const queryClient = useQueryClient();
  const pagerRef = useRef<ScrollView>(null);
  const [tab, setTab] = useState<'matches' | 'bids'>(initialTab === 'bids' ? 'bids' : 'matches');
  const positionedBids = useRef(false);
  useEffect(() => {
    positionedBids.current = false;
    if (initialTab === 'bids') { setTab('bids'); pagerRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: false }); }
  }, [id, initialTab]);
  const [invite, setInvite] = useState<{ taskerId: string; name: string } | null>(null);
  const [hire, setHire] = useState<HireContext | null>(null);
  const [actionsVisible, setActionsVisible] = useState(false);
  const [showReopenDatePicker, setShowReopenDatePicker] = useState(false);

  const matches = (matchesQ.data?.matches ?? []).map(matchToView);
  const allOffers = [...(task?.bids ?? []), ...(task?.hireRequests ?? [])].filter((bid) => bid.tasker && bid.status !== 'cancelled');
  const isHire = (bid: TaskBid) => bid.invitedByUser === true || bid.bidType === 'invitation' || bid.bidType === 'invite';
  const bids = allOffers.filter((bid) => !isHire(bid)).map(bidToView);
  const hireRequests = allOffers.filter(isHire).map(bidToView);
  const budgetText = task ? formatNaira(task.budget) : '';
  // Fall back for statuses the palette doesn't know (backend may add new ones).
  const statusColor = (task && STATUS_COLORS[task.status]) || STATUS_COLORS.open;

  const inviteMutation = useMutation({
    mutationFn: (taskerId: string) => inviteTasker({ taskId: id as string, taskerId }),
    onSuccess: () => {
      setInvite(null);
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      Alert.alert('Invite sent', 'The tasker has been invited to bid on your task.');
    },
    onError: (err) => {
      if (handleTaskFundingError(err, { onTopUp: () => router.push('/wallet') })) return;
      Alert.alert('Could not send invite', errorMessage(err));
    },
  });

  const hireMutation = useMutation({
    mutationFn: (v: { taskerId: string; amount: number }) =>
      sendHireRequest({ taskId: id as string, taskerId: v.taskerId, amount: v.amount }),
    onSuccess: () => {
      setHire(null);
      void queryClient.invalidateQueries({ queryKey: ['tasks'] });
      Alert.alert('Hire request sent', 'We’ll let you know when the tasker responds.');
    },
    onError: (err) => {
      if (handleTaskFundingError(err, { onTopUp: () => router.push('/wallet') })) return;
      Alert.alert('Could not send hire request', errorMessage(err));
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (reason: string) => changeTaskStatus(id as string, 'cancelled', reason),
    onSuccess: (response) => {
      setCancelModalVisible(false);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: ['wallet'] });
      Alert.alert('Task cancelled', cancellationMessage(response.refundedAmount), [
        { text: 'OK', onPress: () => router.back() },
      ]);
    },
    onError: (err) => { if ((err as { status?: number }).status === 409) { setCancelModalVisible(false); void queryClient.invalidateQueries({ queryKey: ['tasks'] }); } Alert.alert('Could not cancel task', errorMessage(err)); },
  });

  const confirmCancel = () => { setCancellationReason(''); setCustomCancellationReason(''); setCancelModalVisible(true); };

  const deleteMutation = useMutation({
    mutationFn: () => deleteTask(id as string),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      Alert.alert('Task deleted', 'The task has been removed.', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    },
    onError: (err) => { if ((err as { status?: number }).status === 409) void queryClient.invalidateQueries({ queryKey: ['tasks'] }); Alert.alert('Could not delete task', errorMessage(err)); },
  });
  const reopenMutation = useMutation({
    mutationFn: (deadline?: string) => reopenTask(id as string, deadline),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.task(id as string) });
      Alert.alert('Task reopened', 'Your task is open for bids again.');
    },
    onError: (err) => Alert.alert('Could not reopen task', errorMessage(err)),
  });
  const chooseReopen = () => task && canReopenTask(task) && Alert.alert('Reopen task', 'Choose a new bidding deadline or keep bidding open. Your task budget will be held in escrow.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'No deadline', onPress: () => reopenMutation.mutate(undefined) },
    { text: 'Choose date', onPress: () => setShowReopenDatePicker(true) },
  ]);

  // The backend refuses to delete once work has started; cancelling is the path
  // for those, and it also handles the escrow refund.
  const canDelete = canDeleteTask(task?.status);

  const confirmDelete = () =>
    Alert.alert(
      'Delete task',
      'This permanently removes the task and notifies anyone who bid. This cannot be undone.',
      [
        { text: 'Keep task', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate() },
      ],
    );

  const openChatMutation = useMutation({
    mutationFn: (bidId: string) => createOrGetConversation({ taskId: id as string, bidId }),
    onSuccess: (res) => {
      const conv = res.conversation;
      const chatName =
        [conv.tasker?.firstName, conv.tasker?.lastName].filter(Boolean).join(' ') || 'Tasker';
      router.push({ pathname: '/chat', params: { id: conv._id, name: chatName } });
    },
    onError: (err) => {
      if (handleTaskFundingError(err, { onTopUp: () => router.push('/wallet') })) return;
      Alert.alert('Could not open chat', errorMessage(err));
    },
  });

  const goTab = (next: 'matches' | 'bids') => {
    setTab(next);
    pagerRef.current?.scrollTo({ x: next === 'bids' ? SCREEN_WIDTH : 0, animated: true });
  };

  const onPagerScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    const next = idx === 1 ? 'bids' : 'matches';
    if (next !== tab) setTab(next);
  };

  // ---- Tasker-side mutations ----

  const refetchBidState = () => {
    queryClient.invalidateQueries({ queryKey: ['bids', 'tasker'] });
    queryClient.invalidateQueries({ queryKey: ['tasks'] });
  };

  const placeBidMutation = useMutation({
    mutationFn: () =>
      createBid({
        taskId: id as string,
        // Fixed-price tasks ignore the amount server-side; only send one for
        // bidding-enabled tasks, where it's required.
        amount: task?.isBiddingEnabled ? Number(bidAmountInput.replace(/[^0-9.]/g, '')) : undefined,
        message: bidMessageInput.trim() || undefined,
      }),
    onSuccess: () => {
      refetchBidState();
      setPlaceBidVisible(false);
      setSuccessDialogType('submitted');
      setBidUpdatedVisible(true);
    },
    onError: (err) => {
      const outside = priceOutsideLimits(err);
      if (outside) { Alert.alert('Could not place bid', outside); return; }
      showTaskActionError('Could not place bid', err, () => router.push('/nin-verification'));
    },
  });

  const submitBid = () => {
    if (!ensureEmailVerified()) return;
    if (task?.isBiddingEnabled) {
      const amount = Number(bidAmountInput.replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(amount) || amount <= 0) {
        Alert.alert('Enter your bid amount', 'The amount must be a number greater than zero.');
        return;
      }
    }
    placeBidMutation.mutate();
  };

  const withdrawMutation = useMutation({
    mutationFn: (bidId: string) => deleteBid(bidId),
    onSuccess: () => {
      refetchBidState();
      setWithdrawModalVisible(false);
    },
    onError: (err) => Alert.alert('Could not withdraw bid', errorMessage(err)),
  });

  const editBidMutation = useMutation({
    mutationFn: (v: { bidId: string; amount?: number; message?: string }) =>
      updateBid(v.bidId, { amount: v.amount, message: v.message }),
    onSuccess: () => {
      refetchBidState();
      setEditBidSheetVisible(false);
      setSuccessDialogType('updated');
      setBidUpdatedVisible(true);
    },
    onError: (err) => {
      const outside = priceOutsideLimits(err);
      if (outside) { Alert.alert('Could not update bid', outside); return; }
      showTaskActionError('Could not update bid', err, () => router.push('/nin-verification'));
    },
  });

  const submitBidEdit = () => {
    if (!myBid) return;
    let amount: number | undefined;
    // A fixed-price application has no editable amount — message only.
    if (myBid.bidType !== 'fixed') {
      amount = Number(bidAmountInput.replace(/[^0-9.]/g, ''));
      if (!Number.isFinite(amount) || amount <= 0) {
        Alert.alert('Enter your bid amount', 'The amount must be a number greater than zero.');
        return;
      }
    }
    editBidMutation.mutate({
      bidId: myBid._id,
      amount,
      message: bidMessageInput.trim() || undefined,
    });
  };

  const hireResponseMutation = useMutation({
    mutationFn: (v: { bidId: string; action: 'accept' | 'decline' }) =>
      respondToHireRequest(v.bidId, v.action),
    onSuccess: (_res, v) => {
      if (v.action === 'accept') {
        queryClient.setQueriesData({ queryKey: ['bids', 'tasker'] }, (data: unknown) => confirmHireInData(data, v.bidId, task?._id));
        queryClient.setQueryData(queryKeys.task(id as string), (data: unknown) => confirmHireInData(data, v.bidId, task?._id));
      }
      refetchBidState();
      if (v.action === 'accept') {
        setAcceptSheetVisible(false);
        setAcceptedSuccessVisible(true);
      } else {
        setDeclineSheetVisible(false);
        router.back();
      }
    },
    onError: (err) => showTaskActionError('Could not respond to the invitation', err, () => router.push('/nin-verification')),
  });

  // Prefill the shared amount/message inputs with the live bid before editing.
  const openEditBidSheet = () => {
    if (!myBid) return;
    setBidAmountInput(String(myBid.amount));
    setBidMessageInput(myBid.message ?? '');
    setEditBidSheetVisible(true);
  };

  const clientRef = task && typeof task.user === 'object' ? task.user : null;
  const clientName = clientRef?.fullName || 'the client';

  if (isTasker && task && ['closed', 'cancelled'].includes(task.status)) {
    return <View style={[styles.container, { paddingTop: insets.top + 24, paddingHorizontal: 20 }]}>
      <Pressable accessibilityRole="button" onPress={() => router.back()}><Text style={styles.actionsLink}>Back</Text></Pressable>
      <Text style={[styles.headerTitle, { marginTop: 24 }]}>Task unavailable</Text>
      <Text style={styles.stateText}>{task.status === 'cancelled' ? `Cancelled by the customer${cancellationReasonLabel(task.cancellationReason) ? `: ${cancellationReasonLabel(task.cancellationReason)}` : ''}` : 'This task is closed. Bids, invitations and hiring are unavailable.'}</Text>
    </View>;
  }

  if (isTasker) {
    return (
      <View style={styles.container}>
        <StatusBar style="dark" />

        {/* Top bar */}
        <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
          <View style={styles.headerRow}>
            <Pressable hitSlop={8} onPress={() => router.back()}>
              <ArrowLeft width={22} height={22} />
            </Pressable>
            <Text style={styles.headerTitle}>Task Details</Text>
            <Pressable hitSlop={8} onPress={() => {
              if (taskerState === 'invitation_received') {
                setDeclineSheetVisible(true);
              } else {
                setTaskerActionsVisible(true);
              }
            }}>
              <Text style={styles.actionsLink}>Actions</Text>
            </Pressable>
          </View>
        </View>

        {taskQ.isLoading ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={COLORS.brand} />
          </View>
        ) : !task ? (
          <View style={styles.centerState}>
            <Text style={styles.stateText}>Couldn’t load this task.</Text>
            <Pressable hitSlop={8} onPress={() => taskQ.refetch()}>
              <Text style={styles.retry}>Retry</Text>
            </Pressable>
          </View>
        ) : (
        <>
        <ScrollView style={styles.flex} contentContainerStyle={styles.taskerScrollContent} showsVerticalScrollIndicator={false}>
          {/* Remote tag */}
          {locationLabel(task) === 'Remote' && (
            <View style={styles.taskerRemoteBadge}>
              <MaterialCommunityIcons name="laptop" size={14} color="#0d6639" />
              <Text style={styles.taskerRemoteBadgeText}>Remote</Text>
            </View>
          )}

          {/* Title */}
          <Text style={styles.taskerTitleText}>{task.title}</Text>
          <UrgentBadge task={task} />

          {/* Meta items */}
          <View style={styles.taskerMetaRow}>
            <View style={styles.taskerMetaItem}>
              <MapPin width={14} height={14} color="#5a5a70" />
              <Text style={styles.taskerMetaText}>{locationLabel(task)}</Text>
            </View>
            <View style={styles.taskerMetaItem}>
              <Clock width={14} height={14} color="#5a5a70" />
              <Text style={styles.taskerMetaText}>
                {biddingNotice(task) || (task.deadline ? `Bids close ${taskDeadlineLabel(task.deadline)}` : 'No bidding deadline')}
              </Text>
            </View>
            <View style={styles.taskerMetaItem}>
              <Ionicons name="shield-outline" size={14} color="#5a5a70" />
              <Text style={styles.taskerMetaText}>Escrow protected</Text>
            </View>
          </View>

          {/* Budget Card */}
          <View style={styles.taskerBudgetCard}>
            <Text style={styles.taskerBudgetLabel}>
              {task.isBiddingEnabled ? 'Budget (open to bids)' : 'Fixed price'}
            </Text>
            <Text style={styles.taskerBudgetValue}>{formatNaira(task.budget)}</Text>
          </View>

          {/* Description Section */}
          <View style={styles.taskerDetailCard}>
            <Text style={styles.taskerCardSectionTitle}>Description</Text>
            <Text style={styles.taskerDescriptionText}>{task.description}</Text>
          </View>

          {/* Client Card */}
          {clientRef && (
            <View style={styles.taskerDetailCard}>
              <Text style={styles.taskerCardSectionTitle}>Client</Text>
              <View style={styles.taskerClientRow}>
                <Avatar uri={clientRef.profilePicture || ''} />
                <View style={styles.taskerClientInfo}>
                  <Text style={styles.taskerClientName}>{clientRef.fullName || 'Client'}</Text>
                  <Text style={styles.taskerClientMeta}>
                    Posted {formatRelativeTime(task.createdAt)}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* Your Bid Card */}
          {(taskerState === 'bid_sent' || taskerState === 'hire_confirmed') && myBid && (
            <View style={styles.yourBidContainer}>
              <View style={styles.yourBidHeader}>
                <Ionicons name="checkmark-circle" size={18} color="#6c3bff" />
                <Text style={styles.yourBidTitle}>{taskerState === 'hire_confirmed' ? 'Hire request accepted' : 'Your Bid'}</Text>
              </View>
              <View style={styles.yourBidCard}>
                <View style={styles.yourBidCardHeader}>
                  <Text style={styles.yourBidCardTitle}>{task.title}</Text>
                  <Text style={styles.yourBidCardPrice}>{formatNaira(myBid.amount)}</Text>
                </View>
                <View style={styles.yourBidCardMetaRow}>
                  <View style={styles.yourBidCardMetaItem}>
                    <MapPin width={12} height={12} color="#5a5a70" />
                    <Text style={styles.yourBidCardMetaText}>{locationLabel(task)}</Text>
                  </View>
                  <View style={styles.yourBidCardMetaItem}>
                    <Clock width={12} height={12} color="#5a5a70" />
                    <Text style={styles.yourBidCardMetaText}>
                      {formatRelativeTime(myBid.createdAt)}
                    </Text>
                  </View>
                  <View style={styles.yourBidTagPending}>
                    <Text style={styles.yourBidTagText}>{taskerState === 'hire_confirmed' ? 'Awaiting client confirmation' : 'Pending'}</Text>
                  </View>
                </View>
                {!!myBid.message && (
                  <View style={styles.yourBidMessageCard}>
                    <Text style={styles.yourBidMessageText}>&quot;{myBid.message}&quot;</Text>
                  </View>
                )}
              </View>
            </View>
          )}

          {/* Attachments Section */}
          {!!task.images?.length && (
            <View style={styles.taskerDetailCard}>
              <Text style={styles.taskerCardSectionTitle}>Image & Attachment</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.attachmentRow}>
                {task.images.map((img) => (
                  <Image key={img.url} source={{ uri: img.url }} style={styles.attachmentImage} />
                ))}
              </ScrollView>
            </View>
          )}
          <TaskExtras key={task._id} task={task} />
        </ScrollView>

        {/* Bottom Actions for Tasker */}
        <View style={[styles.bottomBarTasker, { paddingBottom: insets.bottom + 16 }]}>
          {taskerState === 'open' && (
            <Pressable
              style={[styles.sheetButton, { backgroundColor: COLORS.brand }]}
              onPress={() => {
                setBidAmountInput('');
                setBidMessageInput('');
                setPlaceBidVisible(true);
              }}>
              <Text style={styles.sheetButtonText}>
                {task.isBiddingEnabled ? 'Place Bid' : 'Apply for Task'}
              </Text>
            </Pressable>
          )}
          {taskerState === 'closed' && (
            <View style={styles.taskerBudgetCard}>
              <Text style={styles.taskerBudgetLabel}>
                {myBid?.closedReason === 'bid_selection_expired' ? 'Expired. The poster did not choose an offer in time.' : biddingNotice(task) || (myBid && task.status === 'open' ? `Your application is ${myBid.status}.` : `This task is no longer open for applications (${statusLabel(task.status)}).`)}
              </Text>
            </View>
          )}

            {taskerState === 'bid_sent' && taskIsAvailable(task) && (
              <>
                <Pressable
                  style={[styles.sheetButton, { backgroundColor: '#ef4444' }]}
                  onPress={() => {
                    setWithdrawModalVisible(true);
                  }}>
                  <Text style={styles.sheetButtonText}>Withdraw Bid</Text>
                </Pressable>
                <Pressable style={styles.btnSecondaryTasker} onPress={openEditBidSheet}>
                  <Text style={styles.btnSecondaryTextTasker}>Edit Bid</Text>
                </Pressable>
              </>
            )}

            {taskerState === 'hire_confirmed' ? <Text style={styles.taskerBudgetLabel}>You accepted this hire request. The client must confirm the hire before you can start work.</Text> : null}
            {taskerState === 'invitation_received' && (
              <Pressable
                style={[styles.sheetButton, { backgroundColor: COLORS.brand }]}
                onPress={() => {
                  setAcceptSheetVisible(true);
                }}>
                <Text style={styles.sheetButtonText}>Accept</Text>
              </Pressable>
            )}
          </View>

        {/* Decline Invitation Modal */}
        <Modal visible={declineSheetVisible} transparent animationType="fade" onRequestClose={() => setDeclineSheetVisible(false)}>
          <Pressable style={styles.modalBackdrop} onPress={() => setDeclineSheetVisible(false)}>
            <View style={styles.successDialog}>
              <Text style={styles.dialogTitle}>Decline Invitation?</Text>
              <Text style={styles.dialogSubtitle}>
                Are you sure you want to decline &quot;{task.title}&quot; from {clientName}? This
                can&apos;t be undone.
              </Text>

              <Pressable
                style={[styles.dialogButton, { backgroundColor: '#ef4444' }]}
                disabled={hireResponseMutation.isPending}
                onPress={() => {
                  if (myBid) hireResponseMutation.mutate({ bidId: myBid._id, action: 'decline' });
                }}>
                {hireResponseMutation.isPending ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.sheetButtonText}>Yes, Decline</Text>
                )}
              </Pressable>

              <Pressable
                style={[styles.btnNotYet, { marginTop: 0 }]}
                onPress={() => setDeclineSheetVisible(false)}>
                <Text style={[styles.btnNotYetText, { color: COLORS.brand }]}>Keep</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>

        {/* Accept Invitation Modal */}
        <Modal visible={acceptSheetVisible} transparent animationType="fade" onRequestClose={() => setAcceptSheetVisible(false)}>
          <Pressable style={styles.modalBackdrop} onPress={() => setAcceptSheetVisible(false)}>
            <View style={styles.successDialog}>
              <Text style={styles.dialogTitle}>Accept Invitation?</Text>
              <Text style={styles.dialogSubtitle}>
                You&apos;re accepting &quot;{task.title}&quot; from {clientName}. The job becomes
                active once the client confirms the hire using task escrow.
              </Text>

              <Pressable
                style={[styles.dialogButton, { backgroundColor: '#10b981' }]}
                disabled={hireResponseMutation.isPending}
                onPress={() => {
                  if (myBid && ensureEmailVerified()) hireResponseMutation.mutate({ bidId: myBid._id, action: 'accept' });
                }}>
                {hireResponseMutation.isPending ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.sheetButtonText}>Yes, Accept</Text>
                )}
              </Pressable>

              <Pressable
                style={[styles.btnNotYet, { marginTop: 0 }]}
                onPress={() => setAcceptSheetVisible(false)}>
                <Text style={[styles.btnNotYetText, { color: COLORS.brand }]}>Cancel</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>

        {/* Invitation Accepted Success Sheet */}
        <Modal visible={acceptedSuccessVisible} transparent animationType="slide" onRequestClose={() => setAcceptedSuccessVisible(false)}>
          <Pressable style={styles.sheetBackdrop} onPress={() => setAcceptedSuccessVisible(false)}>
            <Pressable style={[styles.bottomSheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
              <Pressable style={styles.closeButtonX} onPress={() => setAcceptedSuccessVisible(false)}>
                <Ionicons name="close" size={24} color="#5a5a70" />
              </Pressable>

              {/* 3D Shield Icon with check badge */}
              <View style={{ alignSelf: 'center', marginVertical: 16 }}>
                <View style={{ position: 'relative', width: 80, height: 80 }}>
                  <Image source={SHIELD_IMAGE} style={styles.shield3d} contentFit="contain" />
                  <View style={styles.reminderBadge}>
                    <Ionicons name="checkmark-sharp" size={12} color="#ffffff" />
                  </View>
                </View>
              </View>

              <Text style={[styles.sheetTitle, { textAlign: 'center', marginTop: 12 }]}>Invitation Accepted!</Text>
              <Text style={[styles.sheetSubtitle, { textAlign: 'center', color: '#5a5a70', marginBottom: 12 }]}>
                {clientName} has been asked to confirm the hire for &quot;{task.title}&quot;.
              </Text>

              {/* Steps Container */}
              <View style={styles.stepsContainer}>
                {/* Step 1 */}
                <View style={styles.stepRow}>
                  <View style={[styles.stepIconWrap, { backgroundColor: '#f3eeff' }]}>
                    <Ionicons name="card" size={16} color={COLORS.brand} />
                  </View>
                  <View style={styles.stepInfo}>
                    <Text style={styles.stepTitle}>The client confirms the hire</Text>
                    <Text style={styles.stepSubtitle}>The client confirms using the funds held for this task.</Text>
                  </View>
                </View>

                {/* Step 2 */}
                <View style={styles.stepRow}>
                  <View style={[styles.stepIconWrap, { backgroundColor: '#eff6ff' }]}>
                    <Ionicons name="chatbubble" size={16} color="#1d4ed8" />
                  </View>
                  <View style={styles.stepInfo}>
                    <Text style={styles.stepTitle}>Chat with {clientName}</Text>
                    <Text style={styles.stepSubtitle}>Coordinate details and confirm the task scope.</Text>
                  </View>
                </View>

                {/* Step 3 */}
                <View style={styles.stepRow}>
                  <View style={[styles.stepIconWrap, { backgroundColor: '#edfaf3' }]}>
                    <Ionicons name="checkmark-circle" size={16} color="#0d6639" />
                  </View>
                  <View style={styles.stepInfo}>
                    <Text style={styles.stepTitle}>Start working</Text>
                    <Text style={styles.stepSubtitle}>Once it appears in your Jobs tab, use it to start and complete the task.</Text>
                  </View>
                </View>
              </View>

              {/* Buttons */}
              <Pressable
                style={[styles.sheetButton, { backgroundColor: COLORS.brand, marginTop: 16 }]}
                onPress={() => {
                  setAcceptedSuccessVisible(false);
                  router.push('/tasks');
                }}>
                <Text style={styles.sheetButtonText}>Go to Jobs</Text>
              </Pressable>

              <Pressable
                style={styles.btnNotYet}
                onPress={() => setAcceptedSuccessVisible(false)}>
                <Text style={[styles.btnNotYetText, { color: '#5a5a70' }]}>Maybe Later</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Withdraw Bid Modal */}
        <Modal visible={withdrawModalVisible} transparent animationType="fade" onRequestClose={() => setWithdrawModalVisible(false)}>
          <Pressable style={styles.modalBackdrop} onPress={() => setWithdrawModalVisible(false)}>
            <View style={styles.successDialog}>
              <Text style={styles.dialogTitle}>Withdraw Bid?</Text>
              <Text style={styles.dialogSubtitle}>
                Are you sure you want to withdraw your bid for &quot;{task.title}&quot;? You
                can&apos;t undo this.
              </Text>

              <Pressable
                style={[styles.dialogButton, { backgroundColor: '#ef4444' }]}
                disabled={withdrawMutation.isPending}
                onPress={() => {
                  if (myBid) withdrawMutation.mutate(myBid._id);
                }}>
                {withdrawMutation.isPending ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.sheetButtonText}>Yes, Withdraw Bid</Text>
                )}
              </Pressable>

              <Pressable
                style={[styles.btnNotYet, { marginTop: 0 }]}
                onPress={() => setWithdrawModalVisible(false)}>
                <Text style={[styles.btnNotYetText, { color: COLORS.brand }]}>Cancel</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>

        {/* Edit Your Bid Bottom Sheet */}
        <Modal visible={editBidSheetVisible} transparent animationType="slide" onRequestClose={() => setEditBidSheetVisible(false)}>
          <Pressable style={styles.sheetBackdrop} onPress={() => setEditBidSheetVisible(false)}>
            <Pressable style={[styles.bottomSheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
              <View style={styles.sheetHandle} />
              <Text style={styles.sheetTitle}>Edit Your Bid</Text>

              <View style={[styles.sheetJobCard, { backgroundColor: '#f2f2f7', marginTop: 8 }]}>
                <Text style={[styles.sheetJobTitle, { color: '#5a5a70' }]}>{task.title}</Text>
              </View>

              {/* Fixed-price applications have no editable amount — message only. */}
              {myBid?.bidType !== 'fixed' && (
                <View style={{ gap: 8, width: '100%', marginTop: 8 }}>
                  <Text style={{ fontFamily: 'Geist_600SemiBold', fontSize: 14, color: '#111122', paddingHorizontal: 16 }}>Bid Amount (₦)</Text>
                  <TextInput
                    style={styles.dialogTextInput}
                    value={bidAmountInput}
                    onChangeText={setBidAmountInput}
                    keyboardType="numeric"
                  />
                </View>
              )}

              <View style={{ gap: 8, width: '100%', marginTop: 8 }}>
                <Text style={{ fontFamily: 'Geist_600SemiBold', fontSize: 14, color: '#111122', paddingHorizontal: 16 }}>Message</Text>
                <TextInput
                  style={[styles.dialogTextInput, { height: 96, textAlignVertical: 'top', paddingTop: 12 }]}
                  value={bidMessageInput}
                  onChangeText={setBidMessageInput}
                  placeholder="Tell the client why you are the best fit..."
                  placeholderTextColor="#a0a0ba"
                  multiline
                />
              </View>

              <Pressable
                style={[styles.sheetButton, { backgroundColor: COLORS.brand, marginTop: 16 }, editBidMutation.isPending && { opacity: 0.6 }]}
                disabled={editBidMutation.isPending}
                onPress={submitBidEdit}>
                {editBidMutation.isPending ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.sheetButtonText}>Update bid</Text>
                )}
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Bid Updated Success Modal */}
        <Modal visible={bidUpdatedVisible} transparent animationType="fade" onRequestClose={() => setBidUpdatedVisible(false)}>
          <Pressable style={styles.modalBackdrop} onPress={() => setBidUpdatedVisible(false)}>
            <View style={styles.successDialog}>
              <View style={styles.scallopedIconContainer}>
                <View style={styles.scallopedGreenBox}>
                  <Ionicons name="checkmark" size={44} color="#ffffff" />
                </View>
              </View>
              <Text style={styles.dialogTitle}>
                {successDialogType === 'submitted' ? 'Bid Submitted' : 'Bid Updated'}
              </Text>
              <Text style={styles.dialogSubtitle}>
                {successDialogType === 'submitted'
                  ? 'You will be notified when the client responds.'
                  : `Your bid for "${task.title}" has been updated.`}
              </Text>
              <Pressable
                style={styles.dialogButton}
                onPress={() => {
                  setBidUpdatedVisible(false);
                }}>
                <Text style={styles.dialogButtonText}>Okay</Text>
              </Pressable>
            </View>
          </Pressable>
        </Modal>

        {/* Tasker Actions Bottom Sheet */}
        <Modal visible={taskerActionsVisible} transparent animationType="slide" onRequestClose={() => setTaskerActionsVisible(false)}>
          <Pressable style={styles.sheetBackdrop} onPress={() => setTaskerActionsVisible(false)}>
            <Pressable style={[styles.bottomSheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
              <View style={styles.sheetHandle} />
              <Text style={styles.sheetTitle}>Actions</Text>

              <Pressable
                style={styles.actionRowBtn}
                onPress={() => {
                  setTaskerActionsVisible(false);
                  Alert.alert('Share Task', 'Link copied to clipboard!');
                }}>
                <Ionicons name="share-outline" size={22} color="#111122" />
                <Text style={styles.actionRowText}>Share Task</Text>
              </Pressable>

              <Pressable
                style={styles.actionRowBtn}
                onPress={() => {
                  setTaskerActionsVisible(false);
                  router.push({
                    pathname: '/report-issue',
                    params: { taskId: id ?? '', taskTitle: task?.title ?? '' },
                  });
                }}>
                <Ionicons name="warning-outline" size={22} color="#ef4444" />
                <Text style={[styles.actionRowText, { color: '#ef4444' }]}>Report Task</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Place Your Bid Full-Screen Modal */}
        <Modal visible={placeBidVisible} transparent={false} animationType="slide" onRequestClose={() => setPlaceBidVisible(false)}>
          <View style={[styles.container, { paddingTop: insets.top }]}>
            {/* Custom header matching Image 4 */}
            <View style={styles.topBar}>
              <View style={styles.headerRow}>
                <Pressable hitSlop={8} onPress={() => setPlaceBidVisible(false)}>
                  <ArrowLeft width={22} height={22} />
                </Pressable>
                <Text style={styles.headerTitle}>Bids</Text>
                <View style={{ width: 22 }} />
              </View>
            </View>

            <ScrollView contentContainerStyle={{ padding: 16, gap: 24 }} style={styles.flex}>
              <Text style={{ fontFamily: 'Geist_700Bold', fontSize: 24, color: '#111122', marginTop: 8 }}>
                Place Your Bid
              </Text>

              {/* Amount input — fixed-price tasks apply at the poster's price. */}
              {task.isBiddingEnabled ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontFamily: 'Geist_600SemiBold', fontSize: 15, color: '#111122' }}>
                    Enter your Bid Amount (₦)
                  </Text>
                  <TextInput
                    style={styles.dialogTextInput}
                    placeholder="e.g 1000"
                    placeholderTextColor="#a0a0ba"
                    value={bidAmountInput}
                    onChangeText={setBidAmountInput}
                    keyboardType="numeric"
                  />
                </View>
              ) : (
                <View style={styles.taskerBudgetCard}>
                  <Text style={styles.taskerBudgetLabel}>You&apos;re applying at the fixed price</Text>
                  <Text style={styles.taskerBudgetValue}>{formatNaira(task.budget)}</Text>
                </View>
              )}

              {/* Message input */}
              <View style={{ gap: 8 }}>
                <Text style={{ fontFamily: 'Geist_600SemiBold', fontSize: 15, color: '#111122' }}>
                  Message
                </Text>
                <TextInput
                  style={[styles.dialogTextInput, { height: 120, textAlignVertical: 'top', paddingTop: 12 }]}
                  placeholder="Tell the Client why you are best fit..."
                  placeholderTextColor="#a0a0ba"
                  value={bidMessageInput}
                  onChangeText={setBidMessageInput}
                  multiline
                />
              </View>
            </ScrollView>

            {/* Bottom action button */}
            <View style={{ paddingHorizontal: 16, paddingBottom: insets.bottom + 16 }}>
              <Pressable
                style={[styles.sheetButton, { backgroundColor: COLORS.brand }, placeBidMutation.isPending && { opacity: 0.6 }]}
                disabled={placeBidMutation.isPending}
                onPress={submitBid}>
                {placeBidMutation.isPending ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text style={styles.sheetButtonText}>
                    {task.isBiddingEnabled ? 'Submit Bid' : 'Apply for Task'}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </Modal>
        </>
        )}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />

      {/* Top bar */}
      <View style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
        <View style={styles.headerRow}>
          <Pressable hitSlop={8} onPress={() => router.back()}>
            <ArrowLeft width={22} height={22} />
          </Pressable>
          <Text style={styles.headerTitle}>Task Details</Text>
          <Pressable hitSlop={8} onPress={() => setActionsVisible(true)} disabled={!task}>
            <Text style={[styles.actionsLink, !task && styles.actionsLinkDisabled]}>Actions</Text>
          </Pressable>
        </View>
      </View>

      {taskQ.isLoading ? (
        <View style={styles.centerState}>
          <ActivityIndicator color={COLORS.brand} />
        </View>
      ) : !task ? (
        <View style={styles.centerState}>
          <Text style={styles.stateText}>Couldn’t load this task.</Text>
          <Pressable hitSlop={8} onPress={() => taskQ.refetch()}>
            <Text style={styles.retry}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {taskPosterId(task) === user?._id && taskIsAvailable(task) && locationLabel(task) === 'Address unavailable' && <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/edit-task', params: { id: task._id } })} style={{ marginHorizontal: 20, padding: 14, borderRadius: 12, backgroundColor: '#f3eeff' }}><Text style={{ color: COLORS.brand }}>Add a written task address so taskers know where to go. Tap to update.</Text></Pressable>}
          {/* Header (fixed above the swipeable pages) */}
          <View style={styles.header}>
            <View style={[styles.badge, styles.statusBadge, { backgroundColor: statusColor.bg }]}>
              <Text style={[styles.badgeText, { color: statusColor.text }]}>
                {statusLabel(task.status)}
              </Text>
            </View>

            <Text style={styles.title}>{task.title}</Text>
            <UrgentBadge task={task} />

            <View style={styles.meta}>
              <View style={styles.metaItem}>
                <MapPin width={16} height={16} />
                <Text style={styles.metaText}>{locationLabel(task)}</Text>
              </View>
              <View style={styles.metaItem}>
                <Clock width={16} height={16} />
                <Text style={styles.metaText}>
                  {biddingNotice(task) || (task.deadline ? `Bids close ${taskDeadlineLabel(task.deadline)}` : 'No bidding deadline')}
                </Text>
              </View>
              <View style={styles.metaItem}>
                <Shield width={16} height={16} />
                <Text style={styles.metaText}>Safe</Text>
              </View>
            </View>

            {biddingNotice(task, true) && <Text style={{ color: COLORS.brand, fontSize: 13, lineHeight: 19, marginTop: 8 }}>{biddingNotice(task, true)}</Text>}
            {/* Budget */}
            <View style={styles.tabBudget}>
              <Text style={styles.budgetText}>Budget</Text>
              <Text style={styles.priceText}>{budgetText}</Text>
            </View>
            {isTasker && (task as any).paymentSecured ? (
              <View style={{ paddingHorizontal: 16, marginTop: 8 }}>
                <PaymentSecuredBadge />
              </View>
            ) : null}
            {task.status === 'closed' && canReopenTask(task) ? (
              <Pressable onPress={chooseReopen} disabled={reopenMutation.isPending}
                style={{ backgroundColor: COLORS.brand, borderRadius: 12, padding: 14, alignItems: 'center', marginHorizontal: 16 }}>
                <Text style={{ color: '#ffffff', fontWeight: '600' }}>{reopenMutation.isPending ? 'Reopening…' : 'Reopen task'}</Text>
              </Pressable>
            ) : null}
            {showReopenDatePicker ? (
              <CalendarOverlay value={new Date()} minimumDate={new Date()}
                onDismiss={() => setShowReopenDatePicker(false)}
                onSelect={(date) => {
                  const year = date.getFullYear();
                  const month = String(date.getMonth() + 1).padStart(2, '0');
                  const day = String(date.getDate()).padStart(2, '0');
                  reopenMutation.mutate(`${year}-${month}-${day}`);
                }} />
            ) : null}

            {/* Tabs */}
            <View style={styles.tabs}>
              <Pressable
                style={[styles.tab, tab === 'matches' && styles.tabActive]}
                onPress={() => goTab('matches')}>
                <Text style={[styles.tabText, tab === 'matches' && styles.tabTextActive]}>
                  Smart Matches ({matches.length})
                </Text>
              </Pressable>
              <Pressable
                style={[styles.tab, tab === 'bids' && styles.tabActive]}
                onPress={() => goTab('bids')}>
                <Text style={[styles.tabText, tab === 'bids' && styles.tabTextActive]}>
                  Bids ({bids.length})
                </Text>
              </Pressable>
            </View>
          </View>

          {/* Swipeable pages */}
          <ScrollView
            ref={pagerRef}
            onLayout={() => { if (initialTab === 'bids' && !positionedBids.current) { positionedBids.current = true; pagerRef.current?.scrollTo({ x: SCREEN_WIDTH, animated: false }); } }}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={onPagerScroll}
            style={styles.flex}>
            <ScrollView
              style={{ width: SCREEN_WIDTH }}
              contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 24 }]}
              showsVerticalScrollIndicator={false}>
              <View style={styles.taskerDetailCard}><Text style={styles.taskerCardSectionTitle}>Description</Text><Text style={styles.taskerDescriptionText}>{task.description}</Text></View>
              {matchesQ.isLoading ? (
                <View style={styles.pageState}>
                  <ActivityIndicator color={COLORS.brand} />
                </View>
              ) : matches.length === 0 ? (
                <View style={styles.pageState}>
                  <Text style={styles.stateText}>No matches yet.</Text>
                </View>
              ) : (
                matches.map((m) => (
                  <MatchedCard
                    key={m.id}
                    match={m}
                    onInvite={() => taskIsAvailable(task) ? setInvite({ taskerId: m.id, name: m.name }) : Alert.alert('Bidding ended', 'New invitations are unavailable. Choose an existing offer instead.')}
                    onHire={() =>
                      taskIsAvailable(task) ? setHire({
                        kind: 'hire',
                        taskerId: m.id,
                        name: m.name,
                        avatar: m.avatar,
                        price: budgetText,
                        amount: task.budget,
                      }) : Alert.alert('Bidding ended', 'New hire requests are unavailable. Choose an existing offer instead.')
                    }
                  />
                ))
              )}
              <TaskExtras key={task._id} task={task} />
            </ScrollView>

            <ScrollView
              style={{ width: SCREEN_WIDTH }}
              contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + 24 }]}
              showsVerticalScrollIndicator={false}>
              <View style={styles.taskerDetailCard}><Text style={styles.taskerCardSectionTitle}>Description</Text><Text style={styles.taskerDescriptionText}>{task.description}</Text></View>
              {hireRequests.length > 0 ? <Text style={styles.name}>Hire requests ({hireRequests.length})</Text> : null}
              {hireRequests.map((b) => (
                <BidCard closed={!canSelectOffer(task)} key={b.id} bid={b} onChat={() => openChatMutation.mutate(b.id)}
                  onAccept={() => setHire({ kind: 'accept', bidId: b.id, name: b.name, avatar: b.avatar, price: b.price })} />
              ))}
              <Text style={styles.name}>Bids ({bids.length})</Text>
              {bids.length === 0 ? (
                <View style={styles.pageState}>
                  <Text style={styles.stateText}>No bids yet.</Text>
                </View>
              ) : (
                bids.map((b) => (
                  <BidCard closed={!canSelectOffer(task)}
                    key={b.id}
                    bid={b}
                    onChat={() => openChatMutation.mutate(b.id)}
                    onAccept={() =>
                      setHire({
                        kind: 'accept',
                        bidId: b.id,
                        name: b.name,
                        avatar: b.avatar,
                        price: b.price,
                      })
                    }
                  />
                ))
              )}
              <TaskExtras key={task._id} task={task} />
            </ScrollView>
          </ScrollView>

          <InviteToBidModal
            visible={invite !== null}
            taskerName={invite?.name ?? ''}
            onClose={() => setInvite(null)}
            onSend={async () => {
              if (invite) await inviteMutation.mutateAsync(invite.taskerId);
            }}
          />
          <ReadyToHireModal
            visible={hire !== null}
            taskerName={hire?.name ?? ''}
            taskerAvatar={hire?.avatar ? { uri: hire.avatar } : null}
            taskerPrice={hire?.price ?? null}
            confirmLabel={hire?.kind === 'accept' ? 'Review & Pay' : 'Send Hire Request'}
            pending={hireMutation.isPending}
            onConfirm={() => {
              if (!hire) return;
              if (hire.kind === 'accept') {
                // Review the server-computed escrow adjustment before assigning the task.
                setHire(null);
                router.push({ pathname: '/task-agreement', params: { bidId: hire.bidId } });
              } else {
                hireMutation.mutate({ taskerId: hire.taskerId, amount: hire.amount });
              }
            }}
            onClose={() => setHire(null)}
          />
          <TaskActionsModal
            visible={actionsVisible}
            onClose={() => setActionsVisible(false)}
            onEdit={task?.status === 'open' ? () => router.push({ pathname: '/edit-task' as any, params: { id: id as string } }) : undefined}
            onCancel={task && taskPosterId(task) === user?._id && canCancelTask(task.status) ? confirmCancel : undefined}
            onDelete={canDelete && task && taskPosterId(task) === user?._id ? confirmDelete : undefined}
            onReport={() =>
              router.push({
                pathname: '/report-issue',
                params: { taskId: id ?? '', taskTitle: task?.title ?? '' },
              })
            }
          />
          <Modal
            visible={cancelModalVisible}
            transparent
            animationType="fade"
            onRequestClose={() => !cancelMutation.isPending && setCancelModalVisible(false)}>
            <KeyboardAvoidingView
              behavior={process.env.EXPO_OS === 'ios' ? 'padding' : undefined}
              style={styles.cancelBackdrop}>
              <View style={styles.cancelDialog}>
                <Text style={styles.dialogTitle}>Cancel Task</Text>
                <Text style={styles.dialogSubtitle}>Choose a reason for cancelling this task.</Text>
                <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.cancelReasons}>
                  {CANCELLATION_REASONS.map(({ value: reason, label }) => (
                    <Pressable
                      key={reason}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: cancellationReason === reason }}
                      onPress={() => setCancellationReason(reason)}
                      style={[styles.cancelReasonRow, cancellationReason === reason && styles.cancelReasonSelected]}>
                      <Text style={styles.cancelReasonText}>{label}</Text>
                      <Ionicons name={cancellationReason === reason ? 'radio-button-on' : 'radio-button-off'} size={21} color={COLORS.brand} />
                    </Pressable>
                  ))}
                  {cancellationReason === 'other' && (
                    <TextInput
                      accessibilityLabel="Your cancellation reason"
                      value={customCancellationReason}
                      onChangeText={setCustomCancellationReason}
                      multiline
                      maxLength={500}
                      placeholder="Tell us why you are cancelling"
                      placeholderTextColor={COLORS.textSecondary}
                      style={styles.cancelReasonInput}
                    />
                  )}
                </ScrollView>
                <Pressable
                  accessibilityRole="button"
                  disabled={cancelMutation.isPending || (!cancellationReason || (cancellationReason === 'other' && !customCancellationReason.trim()))}
                  style={[styles.dialogButton, { backgroundColor: '#ef4444' },
                    (cancelMutation.isPending || (!cancellationReason || (cancellationReason === 'other' && !customCancellationReason.trim()))) && { opacity: 0.5 }]}
                  onPress={() => cancelMutation.mutate(cancellationReasonValue(cancellationReason, customCancellationReason))}>
                  {cancelMutation.isPending ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.dialogButtonText}>Confirm Cancellation</Text>}
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={cancelMutation.isPending}
                  style={styles.btnNotYet}
                  onPress={() => setCancelModalVisible(false)}>
                  <Text style={styles.btnNotYetText}>Keep Task</Text>
                </Pressable>
              </View>
            </KeyboardAvoidingView>
          </Modal>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cancelBackdrop: {
    flex: 1,
    justifyContent: 'center',
    backgroundColor: 'rgba(17,17,34,0.55)',
    paddingHorizontal: 16,
  },
  cancelDialog: {
    backgroundColor: COLORS.surface,
    borderRadius: 24,
    padding: 20,
    gap: 12,
    maxHeight: '85%',
  },
  cancelReasons: { gap: 8 },
  cancelReasonRow: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: '#e0e0ea',
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cancelReasonSelected: { borderColor: COLORS.brand, backgroundColor: COLORS.pillBg },
  cancelReasonText: { fontFamily: 'Geist_500Medium', fontSize: 14, color: COLORS.textPrimary },
  cancelReasonInput: {
    minHeight: 84,
    borderWidth: 1,
    borderColor: '#e0e0ea',
    borderRadius: 8,
    padding: 12,
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    color: COLORS.textPrimary,
    textAlignVertical: 'top',
  },
  container: { flex: 1, backgroundColor: COLORS.canvas },
  flex: { flex: 1 },
  topBar: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  headerRow: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    fontFamily: 'Geist_600SemiBold',
    fontSize: 20,
    lineHeight: 25,
    letterSpacing: -0.45,
    color: COLORS.textPrimary,
  },
  actionsLink: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.brandStrong,
  },
  actionsLinkDisabled: {
    opacity: 0.4,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pageState: {
    paddingTop: 48,
    alignItems: 'center',
    gap: 8,
  },
  stateText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textSecondary,
  },
  retry: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.brand,
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  page: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 16,
  },
  statusBadge: {
    alignSelf: 'flex-start',
  },
  title: {
    marginTop: 16,
    fontFamily: 'Geist_700Bold',
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.26,
    color: COLORS.textPrimary,
  },
  meta: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  metaText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    letterSpacing: -0.08,
    color: COLORS.textSecondary,
    flexShrink: 1,
  },
  tabBudget: {
    marginTop: 24,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  budgetText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textSecondary,
  },
  priceText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 20,
    letterSpacing: -0.24,
    color: COLORS.textPrimary,
  },
  tabs: {
    marginTop: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: COLORS.sunken,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  tab: {
    flex: 1,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: COLORS.surface,
  },
  tabText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textSecondary,
  },
  tabTextActive: {
    color: COLORS.textPrimary,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    gap: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  avatarWrap: {
    width: 52,
    height: 52,
    borderRadius: 8,
    backgroundColor: COLORS.pillBg,
    overflow: 'hidden',
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  userInfo: {
    flex: 1,
    gap: 8,
  },
  userDetails: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  name: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.41,
    color: COLORS.textPrimary,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ratingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  tags: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 12,
    lineHeight: 16,
  },
  pill: {
    backgroundColor: COLORS.pillBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pillText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 12,
    lineHeight: 16,
    color: COLORS.brandStrong,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  actionButton: {
    flex: 1,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  bidActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  secondaryButton: {
    backgroundColor: COLORS.sunken,
  },
  secondaryLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.brand,
  },
  primaryButton: {
    backgroundColor: COLORS.brand,
  },
  primaryLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.surface,
  },
  tertiaryButton: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: '#e0e0ea',
  },
  tertiaryLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    letterSpacing: -0.24,
    color: COLORS.textPrimary,
  },
  bidMessage: {
    fontFamily: 'Geist_500Medium',
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.41,
    color: COLORS.textSecondary,
  },
  // Tasker-specific styles
  taskerScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 40,
    gap: 16,
  },
  taskerRemoteBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#edfaf3',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  taskerRemoteBadgeText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 12,
    color: '#0d6639',
  },
  taskerTitleText: {
    fontFamily: 'Geist_700Bold',
    fontSize: 24,
    color: COLORS.textPrimary,
    lineHeight: 30,
    marginTop: 4,
  },
  taskerMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 16,
    marginTop: 4,
  },
  taskerMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  taskerMetaText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
    color: COLORS.textSecondary,
    flexShrink: 1,
  },
  taskerSecuredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#edfaf3',
    borderColor: '#d2f4e1',
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginTop: 8,
  },
  taskerWalletIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: '#d2f4e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskerSecuredInfo: {
    flex: 1,
    gap: 2,
  },
  taskerSecuredTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    color: '#0d6639',
  },
  taskerSecuredSubtitle: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    color: '#0d6639',
  },
  taskerBudgetCard: {
    backgroundColor: '#ffffff',
    borderColor: '#e0e0ea',
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  taskerBudgetLabel: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    color: COLORS.textSecondary,
  },
  taskerBudgetValue: {
    fontFamily: 'Geist_700Bold',
    fontSize: 18,
    color: COLORS.textPrimary,
  },
  taskerDetailCard: {
    backgroundColor: '#ffffff',
    borderColor: '#e0e0ea',
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  taskerCardSectionTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    color: COLORS.textSecondary,
  },
  taskerDescriptionText: {
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: COLORS.textPrimary,
  },
  taskerClientRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  taskerClientAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#f2f2f7',
  },
  taskerClientInfo: {
    gap: 4,
  },
  taskerClientName: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  taskerClientMeta: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  attachmentRow: {
    flexDirection: 'row',
    gap: 12,
  },
  attachmentImage: {
    width: 72,
    height: 72,
    borderRadius: 12,
    backgroundColor: '#f2f2f7',
  },
  bottomBarTasker: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#e0e0ea',
    gap: 8,
  },
  sheetButton: {
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetButtonText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    color: '#ffffff',
  },
  btnSecondaryTasker: {
    height: 48,
    borderRadius: 12,
    backgroundColor: '#f2f2f7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondaryTextTasker: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    color: '#6c3bff',
  },
  reminderModalBox: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 32,
    alignItems: 'center',
    width: '85%',
    alignSelf: 'center',
    marginTop: 'auto',
    marginBottom: 'auto',
    gap: 16,
    borderWidth: 1,
    borderColor: '#e0e0ea',
  },
  shield3d: {
    width: 80,
    height: 80,
  },
  reminderBadge: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#22c55e',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  reminderTitle: {
    fontFamily: 'Geist_700Bold',
    fontSize: 22,
    color: '#111122',
    textAlign: 'center',
  },
  reminderSubtitle: {
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: '#5a5a70',
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 17, 34, 0.4)',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  yourBidContainer: {
    gap: 8,
  },
  yourBidHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 4,
  },
  yourBidTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    color: '#6c3bff',
  },
  yourBidCard: {
    backgroundColor: '#ffffff',
    borderColor: '#e0e0ea',
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  yourBidCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  yourBidCardTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    color: COLORS.textPrimary,
  },
  yourBidCardPrice: {
    fontFamily: 'Geist_700Bold',
    fontSize: 18,
    color: '#6c3bff',
  },
  yourBidCardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  yourBidCardMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  yourBidCardMetaText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  yourBidTagPending: {
    backgroundColor: '#fffbea',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginLeft: 'auto',
  },
  yourBidTagText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 12,
    color: '#b45309',
  },
  yourBidMessageCard: {
    backgroundColor: '#f2f2f7',
    borderRadius: 8,
    padding: 12,
  },
  yourBidMessageText: {
    fontFamily: 'Geist_500Medium',
    fontSize: 14,
    color: COLORS.textSecondary,
    fontStyle: 'italic',
  },
  taskerTimelineList: {
    paddingLeft: 4,
  },
  taskerTimelineRow: {
    flexDirection: 'row',
    minHeight: 56,
  },
  taskerTimelineLeftColumn: {
    alignItems: 'center',
    width: 24,
    marginRight: 16,
  },
  taskerTimelineDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  taskerTimelineDotChecked: {
    backgroundColor: '#6c3bff',
  },
  taskerTimelineDotActive: {
    borderWidth: 2,
    borderColor: '#6c3bff',
    backgroundColor: '#ffffff',
  },
  taskerTimelineInnerDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#6c3bff',
  },
  taskerTimelineDotFuture: {
    backgroundColor: '#c8c8d3',
  },
  taskerTimelineLine: {
    position: 'absolute',
    top: 24,
    bottom: -32,
    width: 2,
    backgroundColor: '#6c3bff',
    zIndex: 0,
  },
  taskerTimelineContent: {
    flex: 1,
    paddingTop: 2,
    gap: 4,
  },
  taskerTimelineText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    color: COLORS.textPrimary,
  },
  taskerTimelineTextActive: {
    color: '#6c3bff',
  },
  taskerTimelineTextFuture: {
    fontFamily: 'Geist_500Medium',
    color: COLORS.textSecondary,
  },
  taskerTimelineTime: {
    fontFamily: 'Geist_500Medium',
    fontSize: 13,
    color: COLORS.textSecondary,
    marginBottom: 8,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(17, 17, 34, 0.4)',
    justifyContent: 'flex-end',
  },
  bottomSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 20,
    width: '100%',
    gap: 16,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    backgroundColor: '#e0e0ea',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  sheetTitle: {
    fontFamily: 'Geist_700Bold',
    fontSize: 20,
    color: '#111122',
    textAlign: 'left',
    paddingHorizontal: 16,
  },
  sheetSubtitle: {
    fontFamily: 'Geist_400Regular',
    fontSize: 14,
    lineHeight: 20,
    color: '#5a5a70',
    textAlign: 'left',
    paddingHorizontal: 16,
  },
  btnNotYet: {
    height: 48,
    borderRadius: 12,
    backgroundColor: '#f2f2f7',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    width: '100%',
  },
  btnNotYetText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    color: '#6c3bff',
  },
  closeButtonX: {
    position: 'absolute',
    top: 20,
    right: 20,
    zIndex: 10,
  },
  acceptedIconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  acceptedPurpleBox: {
    width: 80,
    height: 80,
    borderRadius: 20,
    backgroundColor: '#8b5cf6',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  acceptedPersonWrap: {
    position: 'absolute',
  },
  acceptedGreenCheck: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#10b981',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#8b5cf6',
  },
  stepsContainer: {
    backgroundColor: '#f9f9fb',
    borderRadius: 16,
    padding: 16,
    gap: 16,
    width: '100%',
    marginTop: 8,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  stepIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepInfo: {
    flex: 1,
    gap: 2,
  },
  stepTitle: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 15,
    color: '#111122',
  },
  stepSubtitle: {
    fontFamily: 'Geist_400Regular',
    fontSize: 13,
    lineHeight: 18,
    color: '#5a5a70',
  },
  successDialog: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: 'center',
    width: '85%',
    alignSelf: 'center',
    gap: 16,
    borderWidth: 1,
    borderColor: '#e0e0ea',
  },
  dialogTitle: {
    fontFamily: 'Geist_700Bold',
    fontSize: 22,
    color: '#111122',
    textAlign: 'center',
  },
  dialogSubtitle: {
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 22,
    color: '#5a5a70',
    textAlign: 'center',
  },
  dialogButton: {
    height: 48,
    borderRadius: 12,
    backgroundColor: '#6c3bff',
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  dialogButtonText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 17,
    color: '#ffffff',
  },
  dialogTextInput: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e0e0ea',
    paddingHorizontal: 16,
    fontFamily: 'Geist_500Medium',
    fontSize: 16,
    color: '#111122',
    backgroundColor: '#ffffff',
    width: '100%',
  },
  scallopedIconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 12,
  },
  scallopedGreenBox: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#10b981',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 6,
    borderColor: '#e6f7f0',
  },
  actionRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f2f2f7',
  },
  actionRowText: {
    fontFamily: 'Geist_600SemiBold',
    fontSize: 16,
    color: '#111122',
  },
  sheetJobCard: {
    backgroundColor: '#f2f2f7',
    borderRadius: 12,
    padding: 16,
    gap: 4,
    width: '100%',
  },
  sheetJobTitle: {
    fontFamily: 'Geist_500Medium',
    fontSize: 15,
    color: '#5a5a70',
  },
});
