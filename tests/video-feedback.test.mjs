import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import React from 'react';
import { act, create } from 'react-test-renderer';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function load(relative, mocks, cache = new Map()) {
  if (cache.has(relative)) return cache.get(relative);
  const javascript = ts.transpileModule(readFileSync(path.join(root, relative), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', javascript)((name) => {
    if (name in mocks) return mocks[name];
    if (name.endsWith('.svg')) return { __esModule: true, default: 'Icon' };
    if (name.startsWith('@/')) {
      const file = ['.ts', '.tsx'].map(ext => name.slice(2) + ext).find(file => existsSync(path.join(root, file)));
      return load(file, mocks, cache);
    }
    return require(name);
  }, module, module.exports);
  cache.set(relative, module.exports);
  return module.exports;
}

function harness() {
  const links = [];
  const alerts = [];
  const routes = [];
  const storage = new Map();
  let fundingStatus = 'pending';
  const auth = { accountType: 'user', user: { _id: 'test-user', fullName: 'Test Person', emailAddress: 'test@example.invalid', isEmailVerified: true } };
  let rejectLink = false;
  let pathname = '/wallet';
  const router = { canGoBack: () => true, back: () => routes.push(['back']), push: value => routes.push(['push', value]), replace: value => routes.push(['replace', value]) };
  const queryClient = { refetchQueries: async () => {}, invalidateQueries: async () => {} };
  const categories = ['campus_tasks', 'local_services', 'errands_deliveries', 'digital_remote'].map((name, index) => ({ _id: `category-${index}`, name, displayName: name }));
  const categoriesQuery = { data: { categories: [...categories, ...categories.map((main, index) => ({ _id: `service-${index}`, name: `service-${index}`, displayName: `Service ${index}`, parentCategory: main._id }))] }, isError: false, isLoading: false };
  const balanceQuery = { data: { data: { availableBalance: 1000 }, transactions: [] }, isLoading: false, isError: false };
  const mocks = {
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', Modal: 'Modal', RefreshControl: 'RefreshControl', ActivityIndicator: 'ActivityIndicator',
      Platform: { OS: 'android' }, AppState: { addEventListener: () => ({ remove() {} }) }, StyleSheet: { create: value => value },
      Alert: { alert: (...args) => alerts.push(args) }, Linking: { addEventListener: () => ({ remove() {} }), openURL: async url => { links.push(url); if (rejectLink) throw new Error('Unavailable'); } } },
    'expo-router': { useRouter: () => router, usePathname: () => pathname, useLocalSearchParams: () => ({}) },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    'expo-image': { Image: 'Image' },
    'expo-web-browser': {},
    '@expo/vector-icons': { Ionicons: 'Icon', MaterialCommunityIcons: 'Icon' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@tanstack/react-query': { useQueryClient: () => queryClient },
    '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async key => storage.get(key) ?? null, removeItem: async key => storage.delete(key) } },
    '@/lib/mobile-web-handoff':{continueOnWebsite:async()=>{}},
    '@/lib/auth/auth-context': { useAuth: () => auth },
    '@/lib/auth/biometrics': { confirmWalletFundingBiometrics: async () => true },
    '@/lib/api/queries': { useNotifications: () => ({}), useNearbyTaskers: () => ({}), useCategories: () => categoriesQuery,
      useWalletBalance: () => balanceQuery, useWalletTransactions: () => balanceQuery, useTaskerBalance: () => balanceQuery, useTaskerTransactions: () => balanceQuery },
    '@/lib/api/tasks': { formatNaira: value => `N${value}`, formatShortDate: () => '', formatRelativeTime: () => '', locationLabel: () => '' },
    '@/lib/api/wallet': { verifyFunding: async () => ({ data: { transactionStatus: fundingStatus } }) },
    '@/lib/config': { STELLAR_WALLET_ENABLED: false },
    '@/components/taskhub/recent-tasks': { RecentTasks: () => null },
    '@/components/taskhub/tasker-profile-progress-card': { TaskerProfileProgressCard: () => null },
    '@/hooks/use-tasker-profile-progress': { useTaskerProfileProgress: () => ({ score: 0 }) },
    '@/components/taskhub/screen-header': { ScreenHeader: props => React.createElement('ScreenHeader', props) },
    '@/components/taskhub/fund-wallet-modal': { FundWalletModal: () => null },
  };
  const cache = new Map();
  return { links, alerts, routes, storage, setFundingStatus: status => {fundingStatus=status}, auth, setPathname: value => { pathname = value; }, categories, categoriesQuery, balanceQuery, router, load: file => load(file, mocks, cache), failLink: value => { rejectLink = value; } };
}

test('support chooser routes Chat with Us to WhatsApp and Call Us to the dialer, with retry and payment context', async () => {
  const h = harness();
  const { SupportContactButton } = h.load('components/taskhub/support-contact.tsx');
  let renderer;
  await act(async () => { renderer = create(React.createElement(SupportContactButton, { issue: h.load('lib/support-context.ts').makeSupportIssue('check-payment', new Error('NETWORK_ERROR'), 'test-ref & retry') })); });
  const trigger = () => renderer.root.findByProps({ accessibilityLabel: 'Contact Support' });
  const modal = () => renderer.root.findByType('Modal');
  const options = () => renderer.root.findAllByProps({ accessibilityRole: 'link' });
  await act(async () => trigger().props.onPress());
  assert.equal(modal().props.visible, true);
  h.failLink(true);
  await act(async () => options()[0].props.onPress());
  assert.equal(modal().props.visible, true);
  assert.equal(h.alerts[0][0], 'Could not open WhatsApp');
  h.failLink(false);
  await act(async () => options()[0].props.onPress());
  assert.equal(modal().props.visible, false);
  await act(async () => trigger().props.onPress());
  await act(async () => options()[1].props.onPress());
  assert.equal(modal().props.visible, false);
  assert.deepEqual(h.links.slice(0, 2).map(url => new URL(url).pathname), ['/2347031332517', '/2347031332517']);
  assert.doesNotMatch(renderer.root.findAllByType('Text').map(node => node.props.children).join(' '), /—/);
  assert.equal(h.links[2], 'tel:+2349135308859');
  for (const url of h.links.slice(0, 2)) {
    const message = new URL(url).searchParams.get('text');
    assert.match(message, /Hi, my name is Test Person/);
    assert.match(message, /My email is test@example.invalid/);
    assert.match(message, /payment status could not be retrieved/);
    assert.match(message, /Payment reference: test-ref & retry/);
    assert.doesNotMatch(message, /NETWORK_ERROR|Something went wrong/);
  }
  assert.equal(new URL(h.links[2]).search, '');
  await act(async () => trigger().props.onPress());
  await act(async () => modal().props.onRequestClose());
  assert.equal(modal().props.visible, false);
  await act(async () => renderer.unmount());
});


test('WhatsApp resolves the full identity when the signed-in mobile profile is incomplete', async () => {
  const h = harness();
  h.auth.isAuthenticated = true;
  h.auth.user = { _id: 'test-user' };
  h.auth.refreshProfile = async () => ({ _id: 'test-user', name: 'Ada Okafor', email: 'ada@example.invalid' });
  const { SupportContactModal } = h.load('components/taskhub/support-contact.tsx');
  let renderer;
  await act(async () => { renderer = create(React.createElement(SupportContactModal, { visible: true, onClose() {} })); });
  const chat = renderer.root.findByProps({ accessibilityLabel: 'Channel 1, Chat with Us, +234 703 133 2517' });
  await act(async () => chat.props.onPress());
  const message = new URL(h.links[0]).searchParams.get('text');
  assert.match(message, /Ada Okafor[\s\S]*ada@example.invalid/);
  await act(async () => renderer.unmount());
});

test('each home category resets the previous draft and opens its services directly; Wallet is one tap away', async () => {
  const h = harness();
  const { PostTaskProvider, usePostTask } = h.load('context/PostTaskContext.tsx');
  const Home = h.load('app/(main)/home.tsx').default;
  const { useNewPost } = h.load('hooks/use-new-post.ts');
  let draft;
  let startNewPost;
  function Probe() { draft = usePostTask(); startNewPost = useNewPost(); return null; }
  let renderer;
  await act(async () => { renderer = create(React.createElement(PostTaskProvider, null, React.createElement(Home), React.createElement(Probe))); });
  for (const [index, label] of ['Campus', 'Local', 'Errands', 'Remote'].entries()) {
    await act(async () => draft.patch({ title: 'Old draft', budget: '7500', subCategories: [{ _id: 'old-service' }], university: { id: 'old', name: 'Old Campus' } }));
    const shortcut = renderer.root.findByProps({ accessibilityLabel: `Post a ${label} task` });
    assert.equal(shortcut.props.disabled, false);
    await act(async () => shortcut.props.onPress());
    assert.deepEqual(h.routes.at(-1), ['push', '/post-service']);
    assert.equal(draft.draft.mainCategory._id, h.categories[index]._id);
    assert.equal(draft.draft.title, '');
    assert.equal(draft.draft.budget, '');
    assert.deepEqual(draft.draft.subCategories, []);
    assert.equal(draft.draft.university, null);
  }
  await act(async () => renderer.root.findByProps({ accessibilityLabel: 'Open Wallet' }).props.onPress());
  assert.deepEqual(h.routes.at(-1), ['push', '/wallet']);
  await act(async () => startNewPost({ replace: true }));
  assert.deepEqual(h.routes.at(-1), ['replace', '/post-category']);
  assert.equal(draft.draft.mainCategory, null);
  await act(async () => renderer.unmount());
});

test('failed wallet payment offers the same support chooser with the original reference', async () => {
  const h = harness();
  h.storage.set('@taskhub/pending-wallet-funding:test-user', JSON.stringify({ reference: 'test-funding-reference', amount: 1000, authorizationUrl: 'https://example.invalid/checkout' }));
  const Wallet = h.load('app/wallet.tsx').default;
  let renderer;
  await act(async () => { renderer = create(React.createElement(Wallet)); });
  const check = renderer.root.findAllByType('Pressable').find(node => node.findAllByType('Text').some(text => text.props.children === 'Check payment status'));
  assert.ok(check);
  h.setFundingStatus('failed');
  await act(async () => { await check.props.onPress(); });
  const alert = h.alerts.find(item => item[0] === 'Payment not completed');
  assert.ok(alert);
  await act(async () => alert[2].find(button => button.text === 'Contact Support').onPress());
  assert.equal(renderer.root.findByType('Modal').props.visible, true);
  await act(async () => renderer.root.findAllByProps({ accessibilityRole: 'link' })[0].props.onPress());
  assert.equal(new URL(h.links[0]).pathname, '/2347031332517');
  assert.match(new URL(h.links[0]).searchParams.get('text'), /test-funding-reference/);
  await act(async () => renderer.unmount());
});


test('all app support links obey the designated chat and call numbers', () => {
  const h = harness();
  const { SUPPORT_PHONE_NUMBERS, getSupportContactUrl } = h.load('lib/support-contact.ts');
  assert.equal(SUPPORT_PHONE_NUMBERS[0].actionLabel, 'Chat with Us');
  assert.equal(getSupportContactUrl(SUPPORT_PHONE_NUMBERS[0]).split('?')[0], 'https://wa.me/2347031332517');
  assert.equal(SUPPORT_PHONE_NUMBERS[1].actionLabel, 'Call Us');
  assert.equal(getSupportContactUrl(SUPPORT_PHONE_NUMBERS[1], 'Payment issue'), 'tel:+2349135308859');
  function check(directory) {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, item.name);
      if (item.isDirectory()) check(file);
      else if (/\.tsx?$/.test(file)) assert.doesNotMatch(readFileSync(file, 'utf8'), /tel:\+?2347031332517|wa\.me\/2349135308859/, file);
    }
  }
  for (const directory of ['app', 'components', 'lib']) check(path.join(root, directory));
});


test('floating help drafts follow current readable errors and clear on retry or account/screen change', async () => {
  const h = harness();
  const context = h.load('lib/support-context.ts');
  const { SupportContactButton } = h.load('components/taskhub/support-contact.tsx');
  const scope = context.supportScope('test-user', '/wallet');
  context.setSupportScope(scope);
  let renderer;
  await act(async () => { renderer = create(React.createElement(SupportContactButton, { label: 'Need help?' })); });
  await act(async () => context.captureSupportRequest('/api/wallet/withdraw', 'POST', new Error('INSUFFICIENT_FUNDS'), scope));
  await act(async () => renderer.root.findByProps({ accessibilityLabel: 'Need help?' }).props.onPress());
  await act(async () => renderer.root.findAllByProps({ accessibilityRole: 'link' })[0].props.onPress());
  const message = new URL(h.links.at(-1)).searchParams.get('text');
  assert.match(message, /my name is Test Person/);
  assert.match(message, /submit a withdrawal/);
  assert.match(message, /balance was too low/);
  assert.doesNotMatch(message, /INSUFFICIENT_FUNDS/);
  await act(async () => context.clearSupportIssue('POST:/api/wallet/withdraw', scope));
  assert.equal(context.getSupportSnapshot(), null);
  context.setSupportScope('other-user:/profile');
  context.captureSupportRequest('/api/wallet/withdraw', 'POST', new Error('late old request'), scope);
  assert.equal(context.getSupportSnapshot(), null);
  await act(async () => renderer.unmount());
});

test('support identity handles Tasker names and anonymous visitors without raw technical errors', () => {
  const { buildSupportMessage, makeSupportIssue } = harness().load('lib/support-context.ts');
  const issue = makeSupportIssue('fund-wallet', new Error('INTERNAL_SERVER_ERROR {token: secret} Something went wrong'));
  const message = buildSupportMessage({ firstName: 'Ada', lastName: 'Okafor', emailAddress: 'ada@example.invalid' }, issue);
  assert.match(message, /Hi, my name is Ada Okafor/);
  assert.match(message, /My email is ada@example.invalid/);
  assert.match(message, /payment checkout could not be started/);
  assert.doesNotMatch(message, /secret|INTERNAL_SERVER_ERROR|Something went wrong|token/);
  const anonymous = buildSupportMessage(undefined, issue);
  assert.doesNotMatch(anonymous, /undefined|null|my name is|My email is/);
});


test('an explicit old-account payment issue is not included after the account changes', async () => {
  const h = harness();
  const context = h.load('lib/support-context.ts');
  context.setSupportScope('test-user:/wallet');
  const issue = context.makeSupportIssue('payment-failed', undefined, 'old-account-payment', context.getSupportScope());
  const { SupportContactButton } = h.load('components/taskhub/support-contact.tsx');
  h.auth.user = { _id: 'other-user', fullName: 'Another Person', emailAddress: 'another@example.invalid' };
  context.setSupportScope('other-user:/wallet');
  let renderer;
  await act(async () => { renderer = create(React.createElement(SupportContactButton, { issue })); });
  await act(async () => renderer.root.findByProps({ accessibilityLabel: 'Contact Support' }).props.onPress());
  await act(async () => renderer.root.findAllByProps({ accessibilityRole: 'link' })[0].props.onPress());
  const message = new URL(h.links[0]).searchParams.get('text');
  assert.match(message, /Another Person/);
  assert.match(message, /another@example.invalid/);
  assert.doesNotMatch(message, /old-account-payment|provider reported/);
  await act(async () => renderer.unmount());
});


test('wallet skeleton resolves to real balances or an error and back preserves origin with a Home fallback', async () => {
  const h = harness();
  const Wallet = h.load('app/wallet.tsx').default;
  h.balanceQuery.isLoading = true;
  let renderer;
  await act(async () => { renderer = create(React.createElement(Wallet)); });
  assert.equal(renderer.root.findAllByProps({ accessibilityLabel: 'Loading wallet balances' }).length, 1);
  await act(async () => renderer.root.findByType('ScreenHeader').props.onBack());
  assert.deepEqual(h.routes.at(-1), ['back']);
  h.router.canGoBack = () => false;
  await act(async () => renderer.root.findByType('ScreenHeader').props.onBack());
  assert.deepEqual(h.routes.at(-1), ['replace', '/(main)/home']);
  h.balanceQuery.isLoading = false;
  await act(async () => renderer.update(React.createElement(Wallet)));
  assert.equal(renderer.root.findAllByProps({ accessibilityLabel: 'Loading wallet balances' }).length, 0);
  assert.ok(renderer.root.findAllByType('Text').some(node => node.props.children === 'N1000'));
  h.balanceQuery.isError = true;
  await act(async () => renderer.update(React.createElement(Wallet)));
  assert.ok(renderer.root.findAllByType('Text').some(node => node.props.children === 'Couldn’t load balance'));
  await act(async () => renderer.unmount());
});


test('mobile WhatsApp messages use the current page and preserve its context when opening Help', async () => {
  const cases=[['/wallet',/TaskHub wallet/],['/taskers',/viewing a Tasker/],['/post-details',/posting or editing a task/],['/nin-verification',/verifying my identity/],['/chat',/TaskHub messages/],['/referrals',/referral code/],['/settings',/TaskHub account/]];
  for(const [pathname,expected] of cases){
    const h=harness();const context=h.load('lib/support-context.ts');h.setPathname(pathname);context.setSupportScope(context.supportScope('test-user',pathname));
    const {SupportContactButton}=h.load('components/taskhub/support-contact.tsx');let tree;
    const render=()=>React.createElement(SupportContactButton,{label:'Need help?'});
    await act(async()=>{tree=create(render())});
    const chat=()=>tree.root.findAllByProps({accessibilityRole:'link'})[0].props.onPress();
    await act(async()=>chat());
    let message=new URL(h.links.at(-1)).searchParams.get('text');assert.match(message,expected);assert.match(message,/Test Person/);assert.match(message,/test@example.invalid/);
    h.setPathname('/help-support');context.setSupportScope('test-user:/help-support');await act(async()=>tree.update(render()));
    await act(async()=>chat());message=new URL(h.links.at(-1)).searchParams.get('text');assert.match(message,expected);
    await act(async()=>tree.unmount());
  }
});

test('support uses the latest readable failure, carries it into Help, and clears it after retry or leaving Help', async () => {
  const h=harness();const context=h.load('lib/support-context.ts');const scope='test-user:/wallet';context.setSupportScope(scope);
  const {SupportContactButton}=h.load('components/taskhub/support-contact.tsx');let tree;
  const render=()=>React.createElement(SupportContactButton,{label:'Need help?'});await act(async()=>{tree=create(render())});
  context.captureSupportRequest('/api/wallet/tasker/bank-account','GET',new Error('NETWORK_ERROR'),scope);
  h.setPathname('/help-support');context.setSupportScope('test-user:/help-support');await act(async()=>tree.update(render()));
  const chat=()=>tree.root.findAllByProps({accessibilityRole:'link'})[0].props.onPress();await act(async()=>chat());
  assert.match(new URL(h.links.at(-1)).searchParams.get('text'),/payout bank details/);
  context.clearSupportIssue('GET:/api/wallet/tasker/bank-account',scope);await act(async()=>chat());
  assert.doesNotMatch(new URL(h.links.at(-1)).searchParams.get('text'),/could not be loaded|NETWORK_ERROR/);
  h.setPathname('/profile');context.setSupportScope('test-user:/profile');await act(async()=>tree.update(render()));await act(async()=>chat());
  const message=new URL(h.links.at(-1)).searchParams.get('text');assert.match(message,/TaskHub account/);assert.doesNotMatch(message,/bank|wallet/);
  await act(async()=>tree.unmount());
});

test('identity refresh cannot send the previous account or page after support navigation changes', async () => {
  const h=harness();const context=h.load('lib/support-context.ts');context.setSupportScope('test-user:/wallet');
  h.auth.user={_id:'test-user'};h.auth.isAuthenticated=true;let resolveProfile;
  h.auth.refreshProfile=()=>new Promise(resolve=>{resolveProfile=resolve});
  const {SupportContactButton}=h.load('components/taskhub/support-contact.tsx');let tree;const render=()=>React.createElement(SupportContactButton);
  await act(async()=>{tree=create(render())});await act(async()=>tree.root.findAllByProps({accessibilityRole:'link'})[0].props.onPress());
  h.auth.user={_id:'new-user',fullName:'New Person',emailAddress:'new@example.invalid'};context.setSupportScope('new-user:/wallet');
  await act(async()=>tree.update(render()));
  await act(async()=>resolveProfile({_id:'test-user',fullName:'Old Person',emailAddress:'old@example.invalid'}));
  assert.equal(h.links.length,0);
  await act(async()=>tree.root.findAllByProps({accessibilityRole:'link'})[0].props.onPress());
  const message=new URL(h.links.at(-1)).searchParams.get('text');assert.match(message,/New Person/);assert.doesNotMatch(message,/Old Person|old@example/);
  await act(async()=>tree.unmount());
});


test('leaving support while profile details load does not open an outdated WhatsApp draft', async () => {
  const h = harness();
  h.auth.user = { _id: 'test-user' };
  h.auth.isAuthenticated = true;
  let resolveProfile;
  h.auth.refreshProfile = () => new Promise(resolve => { resolveProfile = resolve; });
  const { SupportContactButton } = h.load('components/taskhub/support-contact.tsx');
  let tree;
  await act(async () => { tree = create(React.createElement(SupportContactButton)); });
  await act(async () => tree.root.findAllByProps({ accessibilityRole: 'link' })[0].props.onPress());
  await act(async () => tree.unmount());
  await act(async () => resolveProfile({ _id: 'test-user', fullName: 'Test Person', emailAddress: 'test@example.invalid' }));
  assert.equal(h.links.length, 0);
});

test('quick categories hide Errands without a child service and still open Remote services directly',async()=>{
 const h=harness();h.categoriesQuery.data.categories=h.categoriesQuery.data.categories.filter(category=>category.parentCategory!==h.categories[2]._id);
 const {PostTaskProvider}=h.load('context/PostTaskContext.tsx');const Home=h.load('app/(main)/home.tsx').default;let renderer;
 await act(async()=>{renderer=create(React.createElement(PostTaskProvider,null,React.createElement(Home)));});
 assert.equal(renderer.root.findAllByProps({accessibilityLabel:'Post a Errands task'}).length,0);
 await act(async()=>renderer.root.findByProps({accessibilityLabel:'Post a Remote task'}).props.onPress());assert.deepEqual(h.routes.at(-1),['push','/post-service']);
 await act(async()=>renderer.unmount());
});
