import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';
const require = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
function load(file, mocks = {}) {
  const code = ts.transpileModule(readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => {
    if (name in mocks) return mocks[name];
    if (name.endsWith('.svg')) return { __esModule: true, default: 'Icon' };
    if (name.startsWith('@/') || name.startsWith('.')) {
      const f = name.startsWith('@/') ? name.slice(2) : path.join(path.dirname(file), name);
      return load(['.ts', '.tsx'].map(ext => f + ext).find(f => existsSync(path.join(root, f))), mocks);
    }
    return require(name);
  }, module, module.exports);
  return module.exports;
}

test('profile names prefer actual first/last fields and consistently support legacy full names', () => {
  const { profileNameParts } = load('lib/profile-name.ts');
  assert.deepEqual(profileNameParts({ firstName: ' Ada ', lastName: 'Obi Okoro', fullName: 'Stale Name' }), { firstName: 'Ada', lastName: 'Obi Okoro', fullName: 'Ada Obi Okoro' });
  assert.deepEqual(profileNameParts({ fullName: '  Élodie   O’Neil ' }), { firstName: 'Élodie', lastName: 'O’Neil', fullName: 'Élodie O’Neil' });
  assert.deepEqual(profileNameParts({ fullName: 'Ada' }), { firstName: 'Ada', lastName: '', fullName: 'Ada' });
});

test('coordinate-only tasks never expose coordinates or map prompts; written and remote locations remain intact', () => {
  const { taskLocationLabel } = load('lib/task-presentation.ts');
  for (const location of [{ latitude: 4.8978331, longitude: 6.906685 }, '4.8978331, 6.906685', { address: '4.8978331, 6.906685' }]) assert.equal(taskLocationLabel({ location }), 'Address unavailable');
  assert.equal(taskLocationLabel({ location: { address: 'Customer supplied address' } }), 'Customer supplied address');
  assert.equal(taskLocationLabel({ mainCategory: { name: 'digital-remote' } }), 'Remote');
});

test('new task descriptions reject blanks and the old example without replacing historical content', async () => {
  const { requireTaskDescription } = load('lib/task-content.ts');
  const old = 'I need my assignment printed and delivered to Zik Hall. Please ensure it is done promptly.';
  for (const description of ['', '  \n ', old, undefined]) assert.throws(() => requireTaskDescription(description));
  assert.equal(requireTaskDescription('  Please collect the signed forms from reception.  '), 'Please collect the signed forms from reception.');
  const requests = [];
  const api = { get: async () => ({ task: { _id: 'task', description: old, status: 'open' } }), put: async (url, body) => requests.push(body), post: async (url, body) => requests.push(body) };
  const tasks = load('lib/api/tasks.ts', { './client': { api } });
  assert.throws(() => tasks.createTask({ description: ' ' }));
  await tasks.updateTask('task', { description: old, title: 'Same saved task' });
  assert.equal(requests[0].description, old);
  await assert.rejects(tasks.updateTask('task', { description: '' }));
});

test('client tasks paginate correctly, exclude other clients, deduplicate and omit closed tasks', async () => {
  const calls = [];
  const one = { _id: 'one', user: { _id: 'client' }, status: 'open' };
  const api = { get: async url => {
    calls.push(url);
    return { totalPages: 2, tasks: url.includes('page=1') ? [one, { _id: 'foreign', user: 'other', status: 'open' }] : [one, { _id: 'two', user: 'client', status: 'open' }, { _id: 'closed', user: 'client', status: 'closed' }] };
  } };
  const { getClientOpenTasks } = load('lib/api/tasks.ts', { './client': { api } });
  assert.deepEqual((await getClientOpenTasks('client')).map(t => t._id), ['one', 'two']);
  assert.equal(calls.length, 2);
});

test('task shares use public links and actual budget/deadline without IDs in the message', () => {
  const { taskShareContent, taskShareUrl } = load('lib/task-share.ts');
  const task = { _id: 'private-id', title: 'Collect documents', budget: 2000, deadline: '2026-12-05' };
  const share = taskShareContent(task);
  assert.equal(share.url, 'https://ngtaskhub.com/tasks/private-id');
  assert.ok(share.text.includes('2026-12-05')); assert.equal(share.text.includes('private-id'), false);
  assert.match(taskShareUrl('whatsapp', task), /^https:\/\/wa\.me/);
  assert.match(taskShareUrl('linkedin', task), /^https:\/\/www\.linkedin\.com/);
});

test('tasker profile editing prefills first/last names and saves other details without changing identity', async () => {
  const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');
  const calls = [], alerts = [];
  const user = { _id: 'tasker', firstName: 'Ada', lastName: 'Okoro', emailAddress: 'ada@example.invalid', address: '4.8,6.9', dateOfBirth: '1998-04-21T00:00:00.000Z', bio: 'Old bio' };
  const mocks = {
    '@tanstack/react-query': require('@tanstack/react-query'),
    'react-native': { View: 'View', Text: 'Text', TextInput: 'TextInput', Pressable: 'Pressable', ScrollView: 'ScrollView', KeyboardAvoidingView: 'View', Platform: { OS: 'ios' }, StyleSheet: { create: x => x }, Alert: { alert: (...args) => alerts.push(args) } },
    'expo-image': { Image: 'Image' }, 'expo-router': { useRouter: () => ({ back() {}, replace() {} }) }, 'expo-status-bar': { StatusBar: 'StatusBar' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }, 'react-native-keyboard-controller': { KeyboardAwareScrollView: 'ScrollView' },
    '@/components/taskhub/screen-header': { ScreenHeader: ({ right }) => React.createElement('View', null, right) },
    '@/components/taskhub/primary-button': { PrimaryButton: 'PrimaryButton' }, '@/components/taskhub/support-contact': { SupportContactButton: 'SupportButton' },
    '@/lib/auth/auth-context': { useAuth: () => ({ user, accountType: 'tasker', refreshProfile: async () => user }) },
    '@/lib/auth/auth-api': { updateProfile: async body => { calls.push(body); return {}; } }, '@/lib/image-picker': {},
  };
  const Screen = load('app/edit-profile.tsx', mocks).default;
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity } } }); let tree;
  await act(async () => { tree = create(React.createElement(QueryClientProvider, { client }, React.createElement(Screen))); });
  assert.equal(tree.root.findByProps({ accessibilityLabel: 'First name' }).props.value, 'Ada');
  assert.equal(tree.root.findByProps({ accessibilityLabel: 'Last name' }).props.value, 'Okoro');
  assert.equal(tree.root.findByProps({ accessibilityLabel: 'First name' }).props.editable, false);
  assert.equal(tree.root.findByProps({ accessibilityLabel: 'Date of birth' }).props.value, '1998-04-21');
  assert.equal(tree.root.findByProps({ accessibilityLabel: 'Date of birth' }).props.editable, false);
  await act(async () => tree.root.findByProps({ placeholder: 'Tell others a bit about yourself...' }).props.onChangeText('Updated real biography'));
  const save = tree.root.findAllByType('Pressable').find(node => node.findAllByType('Text').some(t => t.children.join('') === 'Save'));
  await act(async () => save.props.onPress()); await act(async () => new Promise(resolve => setTimeout(resolve, 15)));
  assert.deepEqual(calls, [{ bio: 'Updated real biography' }]); assert.equal(alerts.length, 0);
  await act(async () => tree.unmount()); client.clear();
});

test('task sharing copies its public link and opens only another real client task', async () => {
  const copied = [], opened = [], navigated = [];
  const task = { _id: 'current', title: 'Print documents', budget: 1000, user: 'client' };
  const mocks = {
    '@tanstack/react-query': { useQuery: () => ({ data: [task, { _id: 'other', title: 'Collect real forms', budget: 2000, location: { address: '15 Real Street' } }] }) },
    '@expo/vector-icons': { MaterialCommunityIcons: 'Icon' },
    'expo-clipboard': { setStringAsync: async value => copied.push(value) },
    'expo-router': { useRouter: () => ({ push: value => navigated.push(value) }) },
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: value => value }, Alert: { alert() { assert.fail('share should not fail'); } }, Linking: { openURL: async url => opened.push(url) } },
    '@/lib/api/tasks': { getClientOpenTasks: async () => [], formatNaira: value => `₦${value}` },
  };
  const { TaskExtras } = load('components/taskhub/task-extras.tsx', mocks); let tree;
  await act(async () => { tree = create(React.createElement(TaskExtras, { task })); });
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'Copy link' }).props.onPress());
  assert.deepEqual(copied, ['https://ngtaskhub.com/tasks/current']);
  await act(async () => tree.root.findByProps({ accessibilityLabel: 'WhatsApp' }).props.onPress());
  assert.match(opened[0], /^https:\/\/wa\.me/);
  const card = tree.root.findAllByType('Pressable').find(node => node.findAllByType('Text').some(t => t.children.join('') === 'Collect real forms'));
  await act(async () => card.props.onPress());
  assert.deepEqual(navigated, [{ pathname: '/task-details', params: { id: 'other' } }]);
  assert.equal(tree.root.findAllByType('Text').some(t => t.children.join('') === 'Print documents'), false);
  await act(async () => tree.unmount());
});

test('posting succeeds once even when the optional profile address save fails', async () => {
  const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');
  const alerts = [], routes = [], posts = [], writes = [];
  const draft = { title: 'Collect documents', description: 'Please collect the signed documents from reception.', budget: '1000', mainCategory: { _id: 'local', name: 'local-services' }, subCategories: [{ _id: 'service', displayName: 'Collection' }], location: '15 Main Road', saveAddressToProfile: true, tags: [], images: [] };
  const mocks = {
    'react-native': { View: 'View', Text: 'Text', ScrollView: 'ScrollView', StyleSheet: { create: value => value }, Alert: { alert: (...args) => alerts.push(args) } },
    'expo-router': { useRouter: () => ({ replace: value => routes.push(value) }) }, 'expo-status-bar': { StatusBar: 'StatusBar' },
    '@/components/taskhub/primary-button': { PrimaryButton: 'PrimaryButton' }, '@/components/taskhub/steps-header': { StepsHeader: 'StepsHeader' },
    '@/context/PostTaskContext': { usePostTask: () => ({ draft, reset() {} }) },
    '@/lib/auth/auth-context': { useAuth: () => ({ user: { _id: 'poster', address: '4.8,6.9' }, accountType: 'user' }) },
    '@/lib/auth/auth-api': { getProfile: async () => ({ user: { _id: 'poster' } }), updateProfile: async body => { writes.push(body); throw new Error('offline'); } },
    '@/lib/api/tasks': { createTask: async body => { posts.push(body); return { task: { _id: 'created' } }; }, formatNaira: String },
  };
  const Screen = load('app/post-review.tsx', mocks).default;
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity } } }); let tree;
  await act(async () => { tree = create(React.createElement(QueryClientProvider, { client }, React.createElement(Screen))); });
  await act(async () => tree.root.findByType('PrimaryButton').props.onPress());
  await act(async () => new Promise(resolve => setTimeout(resolve, 15)));
  assert.equal(posts.length, 1); assert.deepEqual(writes, [{ address: '15 Main Road' }]);
  assert.deepEqual(routes, ['/post-success']); assert.equal(alerts[0][0], 'Task posted');
  await act(async () => tree.unmount()); client.clear();
});
