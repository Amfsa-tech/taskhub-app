import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function fixture({ id = 'local-pending', permission = false, development = false, shown = null, os = 'ios', unavailable = false } = {}) {
  const calls = [], dialogs = [], routes = [], notificationListeners = new Map(), subscriptionListeners = new Set(), appListeners = new Set();
  let currentId = id, resolveId;
  const storage = new Map(shown ? [['@taskhub/push-permission-prompt:v1', shown]] : []);
  const native = { Platform: { OS: os }, Alert: { alert: (...args) => dialogs.push(args) }, AppState: { currentState: 'active', addEventListener: (_, listener) => { appListeners.add(listener); return { remove: () => appListeners.delete(listener) }; } } };
  const sdk = { Debug: { setLogLevel: value => calls.push(['logLevel',value]) }, initialize: value => calls.push(['initialize',value]),
    Notifications: { getPermissionAsync: async () => permission, requestPermission: async fallback => { calls.push(['permission',fallback]); return true; }, addEventListener: (name, fn) => notificationListeners.set(name, fn), removeEventListener: (name, fn) => { if (notificationListeners.get(name) === fn) notificationListeners.delete(name); } },
    User: { pushSubscription: { getIdAsync: () => new Promise(resolve => { resolveId = resolve; queueMicrotask(() => resolve(currentId)); }), addEventListener: (_, fn) => subscriptionListeners.add(fn), removeEventListener: (_, fn) => subscriptionListeners.delete(fn) } },
  };
  const source = ts.transpileModule(readFileSync(new URL('../lib/push.ts',import.meta.url),'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const module = { exports: {} };
  new Function('require','module','exports','__DEV__',source)(name => {
    if (name === 'react-native') return native;
    if (name === 'expo-router') return { router: { push: route => routes.push(route) } };
    if (name === '@react-native-async-storage/async-storage') return { __esModule: true, default: { getItem: async key => storage.get(key) ?? null, setItem: async (key,value) => storage.set(key,value) } };
    if (name === 'react-native-onesignal') { if (unavailable) throw new Error('Native module unavailable'); return { OneSignal: sdk, LogLevel: { Error: 2, Verbose: 6 } }; }
    return require(name);
  },module,module.exports,development);
  return { api: module.exports, calls, dialogs, routes, storage, notificationListeners, subscriptionListeners, appListeners,
    emit: value => { currentId = value; for (const listener of subscriptionListeners) listener({current:{id:value}}); },
    resume: () => { for(const listener of appListeners)listener('active'); },
    lateId: value => resolveId?.(value),
  };
}
const flush = () => new Promise(resolve => setImmediate(resolve));

test('initializes the supplied app once, keeps one listener set, and releases it only after the last owner', async () => {
  const f = fixture(), stop1 = f.api.initPush(), stop2 = f.api.initPush();
  await flush();
  assert.deepEqual(f.calls, [['logLevel',2],['initialize','5b0e51fe-23be-4617-84b6-1b81845bdca6']]);
  assert.equal(f.subscriptionListeners.size,1);assert.equal(f.notificationListeners.size,1);assert.equal(f.appListeners.size,1);
  assert.equal(f.dialogs.length,0);
  stop1();stop1();assert.equal(f.subscriptionListeners.size,1);
  stop2();assert.equal(f.subscriptionListeners.size,0);assert.equal(f.notificationListeners.size,0);assert.equal(f.appListeners.size,0);
  const stop3=f.api.initPush();await flush();assert.equal(f.calls.filter(call=>call[0]==='initialize').length,1);stop3();
});
test('only a real subscription shows the verification dialog, exactly once, and permission waits for Got it', async () => {
  const f=fixture({development:true}),stop=f.api.initPush();await flush();
  for(const value of [null, '', 'local-pending'])f.emit(value);await flush();assert.equal(f.dialogs.length,0);
  f.emit('server-subscription');f.emit('server-subscription');await flush();
  assert.equal(f.dialogs.length,1);assert.equal(f.dialogs[0][0],'Your OneSignal SDK integration is complete!');
  assert.equal(f.calls.filter(call=>call[0]==='permission').length,0);
  await f.dialogs[0][2][0].onPress();assert.deepEqual(f.calls.at(-1),['permission',true]);
  f.resume();await flush();assert.equal(f.dialogs.length,1);stop();
});
test('already registered devices are checked immediately, production copy is branded, and previous consent is respected',async()=>{
  for(const os of ['ios','android']){
    const f=fixture({id:'server-subscription',os}),stop=f.api.initPush();await flush();
    assert.equal(f.dialogs.length,1);assert.equal(f.dialogs[0][0],'Enable TaskHub notifications');
    assert.doesNotMatch(f.dialogs[0][1],/OneSignal/);assert.equal(f.storage.has('@taskhub/push-permission-prompt:v1'),false);f.dialogs[0][2][0].onPress();await flush();assert.equal(f.storage.get('@taskhub/push-permission-prompt:v1'),'shown');stop();
  }
  for(const options of [{permission:true},{shown:'shown'}]){
    const f=fixture({id:'server-subscription',...options}),stop=f.api.initPush();await flush();assert.equal(f.dialogs.length,0);assert.equal(f.calls.some(call=>call[0]==='permission'),false);stop();
  }
});
test('backend registration ignores placeholder IDs and stopped observers never bind a late subscription',async()=>{
  const f=fixture(),ids=[],stop=f.api.watchPushSubscriptionId(id=>ids.push(id));await flush();
  f.emit('local-temporary');f.emit('server-subscription');assert.deepEqual(ids,['server-subscription']);
  stop();f.emit('new-subscription');f.resume();await flush();assert.deepEqual(ids,['server-subscription']);
  const late=fixture({id:'server-late'}),delivered=[];const stopLate=late.api.watchPushSubscriptionId(id=>delivered.push(id));stopLate();await flush();assert.deepEqual(delivered,[]);
});
test('a stopped root never shows a late permission dialog; unsupported runtimes do not break app startup',async()=>{
  const f=fixture({id:'server-subscription'}),stop=f.api.initPush();stop();await flush();assert.equal(f.dialogs.length,0);
  for(const options of [{os:'web'},{unavailable:true}]){
    const f=fixture(options);assert.doesNotThrow(()=>f.api.initPush()());assert.doesNotThrow(()=>f.api.watchPushSubscriptionId(()=>{})());assert.equal(f.dialogs.length,0);
  }
});
test('Expo profiles preserve bundle IDs, Firebase settings and matching push environments',()=>{
  const configure=require('../app.config.js'),base=JSON.parse(readFileSync(new URL('../app.json',import.meta.url),'utf8')).expo,previous=process.env.EAS_BUILD_PROFILE;
  try{
    for(const [profile,mode]of [['development','development'],['preview','production'],['production','production']]){
      process.env.EAS_BUILD_PROFILE=profile;const config=configure({config:base});assert.equal(config.plugins[0][0],'onesignal-expo-plugin');assert.equal(config.plugins[0][1].mode,mode);assert.equal(config.ios.entitlements['aps-environment'],mode);assert.equal(config.ios.bundleIdentifier,'com.amfsatech.taskhub');assert.equal(config.android.package,'com.taskhub.connect');assert.equal(config.android.googleServicesFile,base.android.googleServicesFile);assert.ok(config.ios.infoPlist.UIBackgroundModes.includes('remote-notification'));assert.deepEqual(config.ios.entitlements['com.apple.security.application-groups'],['group.com.amfsatech.taskhub.onesignal']);
    }
  }finally{if(previous===undefined)delete process.env.EAS_BUILD_PROFILE;else process.env.EAS_BUILD_PROFILE=previous;}
});

test('the actual Expo plugin declares one iOS extension with the existing shared App Group',()=>{
  const configure=require('../app.config.js'),withOneSignal=require('onesignal-expo-plugin');
  const base=JSON.parse(readFileSync(new URL('../app.json',import.meta.url),'utf8')).expo;
  const config=configure({config:base});
  const generated=withOneSignal(config,config.plugins[0][1]);
  const extensions=generated.extra.eas.build.experimental.ios.appExtensions;
  assert.equal(extensions.length,1);
  assert.equal(extensions[0].targetName,'OneSignalNotificationServiceExtension');
  assert.equal(extensions[0].bundleIdentifier,'com.amfsatech.taskhub.OneSignalNotificationServiceExtension');
  assert.deepEqual(extensions[0].entitlements['com.apple.security.application-groups'],['group.com.amfsatech.taskhub.onesignal']);
});

test('EAS file variables can provide Firebase configuration without committing credentials',()=>{
  const configure=require('../app.config.js'),previous=process.env.GOOGLE_SERVICES_JSON;
  try{
    process.env.GOOGLE_SERVICES_JSON='/eas/files/google-services.json';
    assert.equal(configure({config:{android:{package:'com.taskhub.connect'},plugins:[]}}).android.googleServicesFile,'/eas/files/google-services.json');
  }finally{if(previous===undefined)delete process.env.GOOGLE_SERVICES_JSON;else process.env.GOOGLE_SERVICES_JSON=previous;}
});
