import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import React from 'react';
import { act, create } from 'react-test-renderer';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const { QueryClient, QueryClientProvider } = require('@tanstack/react-query');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const campus = { _id: 'campus', name: 'campus-tasks', displayName: 'Campus Tasks' };
const local = { _id: 'local', name: 'local-services', displayName: 'Local Services' };
const tutoring = { _id: 'tutoring', displayName: 'Tutoring' }, plumbing = { _id: 'plumbing', displayName: 'Plumbing' };
const groups = [{ main: campus, subs: [tutoring] }, { main: local, subs: [plumbing] }];
const universities = [{ _id: 'university', name: 'University of Lagos' }];
async function fixture({ role = 'tasker', saved = null, service = tutoring, catalog = 'ready', logisticsOnly = false } = {}) {
  const requests = [], alerts = [], routes = [];
  const logistics = { _id: 'logistics', name: 'logistics', displayName: 'Logistics Task' };
  const catalogGroups = logisticsOnly ? [{ main: logistics, subs: [] }] : groups;
  const user = { _id: 'person', university: saved, mainCategories: logisticsOnly ? [logistics] : [campus, local], subCategories: logisticsOnly ? [] : [service], roleCreation: { missingFields: [] } };
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false, gcTime: Infinity }, queries: { retry: false, gcTime: Infinity } } });
  const mocks = {
    '@expo/vector-icons': { MaterialCommunityIcons: 'Icon' },
    '@tanstack/react-query': require('@tanstack/react-query'),
    'expo-router': { useLocalSearchParams: () => ({}), useRouter: () => ({ back: () => routes.push('back'), replace: route => routes.push(route) }) },
    'expo-status-bar': { StatusBar: 'StatusBar' },
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView', TextInput: 'TextInput', ActivityIndicator: 'Spinner', StyleSheet: { create: x => x }, Alert: { alert: (...args) => alerts.push(args) } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '@/lib/api/categories': { groupCategories: () => catalogGroups },
    '@/lib/api/queries': { useCategories: () => ({ data: { categories: [] } }), useUniversities: () => ({ data: catalog === 'ready' ? { universities } : undefined, isError: catalog === 'error', isLoading: catalog === 'loading', refetch() {} }) },
    '@/lib/auth/auth-api': { getProfile: async () => ({ user }), updateTaskerCategories: async payload => { requests.push(['update', payload]); } },
    '@/lib/api/client': { ApiError: class extends Error {} },
    '@/lib/auth/auth-context': { useAuth: () => ({ user, accountType: role, refreshProfile: async () => user, createRoleAndSwitch: async payload => { requests.push(['create', payload]); } }) },
  };
  const source = readFileSync(new URL('../app/tasker-services.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => name in mocks ? mocks[name] : require(name), module, module.exports);
  const Screen = module.exports.default;
  let tree;
  await act(async () => { tree = create(React.createElement(QueryClientProvider, { client }, React.createElement(Screen))); });
  const button = label => tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label || node.findAllByType('Text').some(text => text.children.join('') === label));
  await act(async () => button(logisticsOnly ? 'Continue with 1 Selected' : 'Continue with 2 Selected').props.onPress());
  return { tree, requests, alerts, button, save: async () => { await act(async () => button('Save').props.onPress()); await act(async () => new Promise(resolve => setTimeout(resolve, 15))); }, close: async () => { await act(async () => tree.unmount()); client.clear(); } };
}

test('taskers can save campus services without attending a university, including an unavailable directory', async () => {
  for (const catalog of ['ready', 'loading', 'error']) {
    const f = await fixture({ catalog });
    assert.equal(f.button('Save').props.disabled, false);
    await f.save();
    assert.equal(f.requests.length, 1);
    assert.deepEqual(f.requests[0], ['update', { mainCategories: ['campus', 'local'], subCategories: ['tutoring'], university: null }]);
    assert.equal(f.alerts.length, 0);
    await f.close();
  }
});

test('a graduate can clear a saved university without it being restored by profile hydration', async () => {
  const f = await fixture({ saved: 'University of Lagos' });
  await act(async () => f.button('No university / Not applicable').props.onPress());
  assert.equal(f.button('No university / Not applicable').props.accessibilityState.selected, true);
  await f.save(); assert.equal(f.requests[0][1].university, null);
  await f.close();
});

test('new tasker role creation permits no university while retaining the chosen services', async () => {
  const f = await fixture({ role: 'user' }); await f.save();
  assert.deepEqual(f.requests, [['create', { user_type: 'tasker', mainCategories: ['campus', 'local'], subCategories: ['tutoring'], university: null }]]);
  await f.close();
});

test('optional university selection remains supported and local services never require one', async () => {
  const chosen = await fixture();
  await act(async () => chosen.button('University of Lagos').props.onPress());
  await chosen.save(); assert.equal(chosen.requests[0][1].university, 'University of Lagos'); await chosen.close();
  const localOnly = await fixture({ service: plumbing }); await localOnly.save();
  assert.deepEqual(localOnly.requests[0][1].subCategories, ['plumbing']);
  assert.equal(localOnly.requests[0][1].university, null); await localOnly.close();
});

test('a Logistics-only rider can save the real main category without inventing a subcategory', async () => {
  for (const role of ['tasker', 'user']) {
    const f = await fixture({ logisticsOnly: true, role });
    try { assert.equal(f.button('Save').props.disabled, false); await f.save(); assert.deepEqual(f.requests[0][1].mainCategories, ['logistics']); assert.deepEqual(f.requests[0][1].subCategories, []); assert.equal(f.requests[0][1].university, null); }
    finally { await f.close(); }
  }
});

test('clearing a Logistics-only service removes the main selection and disables saving', async () => {
  const f = await fixture({ logisticsOnly: true });
  try { await act(async () => f.button('Clear all').props.onPress()); assert.equal(f.button('Save').props.disabled, true); assert.equal(f.requests.length, 0); }
  finally { await f.close(); }
});
