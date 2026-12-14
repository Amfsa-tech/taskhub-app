import { saveTaskAddressIfMissing, writtenAddress } from '@/lib/task-address';
import { getProfile, updateProfile } from '@/lib/auth/auth-api';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/taskhub/primary-button';
import { StepsHeader } from '@/components/taskhub/steps-header';
import { usePostTask } from '@/context/PostTaskContext';
import { useAuth } from '@/lib/auth/auth-context';
import { createTask, formatNaira } from '@/lib/api/tasks';
import { priceOutsideLimits } from '@/lib/price-guidance';

const COLORS = {
  canvas: '#f9f9fb',
  surface: '#ffffff',
  textPrimary: '#111122',
  textSecondary: '#5a5a70',
};

export default function PostReviewScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { draft, reset } = usePostTask();
  const { user, accountType, refreshProfile } = useAuth();

  const budgetNum = Number(draft.budget.replace(/[^\d.]/g, ''));
  const serviceValue =
    draft.subCategories.map((s) => s.displayName).join(', ') ||
    draft.mainCategory?.displayName ||
    'Not available';

  const summary: { label: string; value: string; emphasized?: boolean }[] = [
    { label: 'Category', value: draft.mainCategory?.displayName || 'Not available' },
    { label: 'Service', value: serviceValue },
    { label: 'Title', value: draft.title.trim() || 'Not available' },
    { label: 'Budget', value: budgetNum > 0 ? formatNaira(budgetNum) : 'Not available', emphasized: true },
    { label: 'Bidding', value: draft.isBiddingEnabled ? 'Enabled' : 'Disabled' },
    { label: 'Bidding deadline', value: draft.biddingDeadline || 'No deadline' },
    { label: 'Location', value: draft.location || 'Remote' },
    ...(draft.university ? [{ label: 'University', value: draft.university.name }] : []),
    ...(draft.images.length > 0
      ? [{ label: 'Photos', value: `${draft.images.length} attached` }]
      : []),
  ];

  const createMutation = useMutation({
    mutationFn: async () => {
      const result = await createTask(
        {
          title: draft.title.trim(),
          description: draft.description.trim(),
          mainCategory: draft.mainCategory!._id,
          categories: draft.subCategories.map((s) => s._id),
          budget: budgetNum,
          isBiddingEnabled: draft.isBiddingEnabled,
          tags: draft.tags,
          ...(draft.biddingDeadline ? { deadline: draft.biddingDeadline } : {}),
          ...(draft.location.trim()
            ? { location: { address: draft.location.trim() } }
            : {}),
          ...(draft.university ? { university: draft.university.id } : {}),
        },
        draft.images,
      );
      const addressResult = await saveTaskAddressIfMissing(!!draft.saveAddressToProfile && !writtenAddress(user?.address), draft.location,
        async () => { const latest = (await getProfile(accountType!)).user; if (latest._id !== user?._id) throw new Error('Account changed'); return { address: 'address' in latest ? latest.address : undefined }; }, address => updateProfile({ address }));
      return { ...result, addressResult };
    },
    onSuccess: async (result) => {
      if (result.addressResult === 'saved') await refreshProfile().catch(() => null);
      queryClient.invalidateQueries({ queryKey: ['tasks'] });
      router.replace('/post-success');
      reset();
      if (result.addressResult === 'failed') Alert.alert('Task posted', 'Your task is live, but we could not save the address to your profile. You can update it from Edit Profile.');
    },
    onError: (err) => {
      const outside = priceOutsideLimits(err);
      Alert.alert(
        'Could not post task',
        outside || (err instanceof Error ? err.message : 'Please try again.'),
      );
    },
  });

  const submit = () => {
    if (!draft.mainCategory || draft.subCategories.length === 0) {
      Alert.alert('Missing details', 'Please choose a category and at least one service.');
      return;
    }
    if (draft.title.trim().length < 5 || draft.description.trim().length < 20) {
      Alert.alert('Missing details', 'Please add a title and description.');
      return;
    }
    if (!Number.isFinite(budgetNum) || budgetNum < 1000) {
      Alert.alert('Invalid budget', 'Minimum budget is ₦1,000.');
      return;
    }
    if (!/digital|remote/i.test(draft.mainCategory?.name ?? '') &&
      !writtenAddress(draft.location)) {
      Alert.alert('Missing location', 'Enter the task address.');
      return;
    }
    // Email verification is required before posting. Blocking here keeps the
    // draft intact (it lives in PostTaskContext) so no work is lost.
    if (user && user.isEmailVerified === false) {
      Alert.alert(
        'Verify your email',
        'Please verify your email before posting a task.',
        [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Verify Email',
            onPress: () =>
              router.push({
                pathname: '/otp',
                params: { email: user.emailAddress, type: accountType ?? 'user' },
              }),
          },
        ],
      );
      return;
    }
    createMutation.mutate();
  };

  return (
    <View style={styles.container}>
      <StatusBar style="dark" />
      <StepsHeader step={4} />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.title}>Review & Post</Text>
          <Text style={styles.subtitle}>Make sure everything looks good.</Text>
        </View>

        <View style={styles.card}>
          {summary.map((row) => (
            <View key={row.label} style={styles.row}>
              <Text style={styles.rowLabel}>{row.label}</Text>
              <Text style={[styles.rowValue, row.emphasized && styles.rowValueEmphasized]}>
                {row.value}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.buttonWrap}>
          <PrimaryButton
            label={createMutation.isPending ? 'Posting…' : 'Post Task'}
            disabled={createMutation.isPending}
            onPress={submit}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.canvas,
  },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 24,
  },
  header: {
    gap: 8,
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontFamily: 'Geist_700Bold',
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.26,
    color: COLORS.textPrimary,
    width: '100%',
  },
  subtitle: {
    fontFamily: 'Geist_400Regular',
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.24,
    color: COLORS.textSecondary,
    width: '100%',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    padding: 16,
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
  },
  rowLabel: {
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.32,
    color: COLORS.textSecondary,
  },
  rowValue: {
    flex: 1,
    fontFamily: 'Geist_400Regular',
    fontSize: 16,
    lineHeight: 21,
    letterSpacing: -0.32,
    color: COLORS.textPrimary,
    textAlign: 'right',
  },
  rowValueEmphasized: {
    fontFamily: 'Geist_600SemiBold',
  },
  buttonWrap: {
    marginTop: 40,
  },
});
