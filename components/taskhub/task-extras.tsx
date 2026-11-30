import { useQuery } from '@tanstack/react-query';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { getClientOpenTasks, formatNaira, type Task } from '@/lib/api/tasks';
import { taskPosterId } from '@/lib/task-content';
import { taskLocationLabel } from '@/lib/task-presentation';
import { taskShareContent, taskShareUrl } from '@/lib/task-share';

export function TaskExtras({ task }: { task: Task }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const clientId = taskPosterId(task);
  const more = useQuery({ queryKey: ['client-open-tasks', clientId], enabled: !!clientId,
    queryFn: ({ signal }) => getClientOpenTasks(clientId, signal), staleTime: 60_000 });
  const others = more.data?.filter(other => other._id !== task._id).slice(0, 3) || [];
  const share = async (channel: 'whatsapp' | 'x' | 'linkedin' | 'copy') => {
    if (busy) return;
    setBusy(channel);
    try {
      if (channel === 'copy') { await Clipboard.setStringAsync(taskShareContent(task).url); setCopied(true); }
      else await Linking.openURL(taskShareUrl(channel, task));
    } catch { Alert.alert('Could not share task', 'Please try again or copy the link.'); }
    finally { setBusy(null); }
  };
  return <View style={styles.group}>
    <View style={styles.shareCard}>
      <Text style={styles.title}>Know someone who should see this?</Text>
      <Text style={styles.copy}>Send them this task on TaskHub. They can check the details and bidding deadline from the link.</Text>
      <View style={styles.actions}>{([
        ['whatsapp', 'WhatsApp', 'whatsapp'], ['x', 'X', 'twitter'], ['linkedin', 'LinkedIn', 'linkedin'], ['copy', copied ? 'Link copied' : 'Copy link', 'link-variant'],
      ] as const).map(([channel, label, icon]) => <Pressable key={channel} accessibilityRole="button" accessibilityLabel={label} disabled={!!busy}
        onPress={() => void share(channel)} style={[styles.action, channel === 'whatsapp' && styles.primary]}>
        {busy === channel ? <ActivityIndicator color={channel === 'whatsapp' ? '#ffffff' : '#6c3bff'} /> : <MaterialCommunityIcons name={icon} size={18} color={channel === 'whatsapp' ? '#ffffff' : '#6c3bff'} />}
        <Text style={[styles.actionText, channel === 'whatsapp' && styles.onBrand]}>{label}</Text>
      </Pressable>)}</View>
    </View>
    {!!clientId && <View style={styles.more}>
      <Text style={styles.title}>More tasks by this client</Text>
      {more.isLoading ? <ActivityIndicator accessibilityLabel="Loading client tasks" color="#6c3bff" /> : more.isError ? <Pressable accessibilityRole="button" onPress={() => more.refetch()}><Text style={styles.actionText}>Could not load tasks. Tap to retry.</Text></Pressable> : others.length ? others.map(other => <Pressable key={other._id} accessibilityRole="button" onPress={() => router.push({ pathname: '/task-details', params: { id: other._id } })} style={styles.task}>
        <Text style={styles.taskTitle}>{other.title}</Text><Text style={styles.copy} numberOfLines={1} ellipsizeMode="tail">{taskLocationLabel(other)}</Text>
        <Text style={styles.actionText}>{formatNaira(other.budget)}  ›</Text>
      </Pressable>) : <Text style={styles.copy}>No other open tasks from this client right now.</Text>}
    </View>}
  </View>;
}
const styles = StyleSheet.create({
  group: { gap: 24, marginVertical: 20 },
  shareCard: { backgroundColor: '#f3eeff', borderWidth: 1, borderColor: '#e4d6ff', borderRadius: 20, padding: 18, gap: 12 },
  title: { fontFamily: 'Geist_600SemiBold', fontSize: 18, lineHeight: 25, color: '#111122' },
  copy: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 21, color: '#5a5a70' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { width: '47%', minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 24, backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#e4d6ff', paddingHorizontal: 10 },
  primary: { backgroundColor: '#6c3bff', borderColor: '#6c3bff' }, actionText: { fontFamily: 'Geist_600SemiBold', fontSize: 14, color: '#6c3bff' }, onBrand: { color: '#ffffff' },
  more: { gap: 12 }, task: { borderWidth: 1, borderColor: '#e4e4ee', borderRadius: 16, backgroundColor: '#ffffff', padding: 16, gap: 8 },
  taskTitle: { fontFamily: 'Geist_600SemiBold', fontSize: 16, color: '#111122' },
});
