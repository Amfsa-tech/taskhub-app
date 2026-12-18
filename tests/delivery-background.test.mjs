import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
function compile(file, mocks) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  new Function('require', 'module', 'exports', code)(name => { if (!(name in mocks)) throw new Error(`Unexpected dependency ${name}`);return mocks[name]; }, module, module.exports);
  return module.exports;
}
function setup() {
  const values = new Map(), owner = { taskId: 'delivery', accountId: 'rider' };
  const state = { session: { token: 'rider-token', accountType: 'tasker', user: { _id: 'rider' } }, principal: 'rider-token', granted: true, running: false, starts: [], stops: 0, sends: [], failure: null, renew: false, callback: null };
  const module = compile('../lib/delivery-background.ts', {
    '@react-native-async-storage/async-storage': { getItem: async key => values.get(key) ?? null, setItem: async (key, value) => { values.set(key, value); }, removeItem: async key => { values.delete(key); } },
    'expo-location': { Accuracy: { High: 4 }, ActivityType: { AutomotiveNavigation: 1 }, getBackgroundPermissionsAsync: async () => ({ granted: state.granted }), hasStartedLocationUpdatesAsync: async () => state.running, stopLocationUpdatesAsync: async () => { state.stops++;state.running=false; }, startLocationUpdatesAsync: async (name, options) => {state.starts.push({name, options});state.running=true;} },
    'expo-task-manager': { isAvailableAsync: async () => true, isTaskDefined: () => false, defineTask: (_, callback) => {state.callback=callback;} },
    '@/lib/api/client': { getApiToken: () => state.principal, refreshApiToken: async () => { if (!state.renew) return null;state.principal='renewed';state.session.token='renewed';state.failure=null;return 'renewed'; }, api: { post: async (path, data, options) => {state.sends.push({path,data,options});if(state.failure) throw state.failure;} } },
    '@/lib/auth/storage': { loadSession: async () => state.session },
    '@/lib/logistics': { validCoordinates: value => Number.isFinite(value.latitude) && Number.isFinite(value.longitude) },
  });
  return { state, module, owner, values };
}
const point = { latitude: 6.5, longitude: 3.3 };
test('native background registration requires permission and the owning rider session; setup is idempotent', async () => {
  const {state,module,owner,values} = setup();
  state.granted=false; assert.equal(await module.startBackgroundDelivery(owner),false);
  state.granted=true; assert.equal(await module.startBackgroundDelivery({...owner,accountId:'other'}),false);
  assert.equal(state.starts.length,0);
  assert.equal(await module.startBackgroundDelivery(owner),true);
  assert.equal(await module.startBackgroundDelivery(owner),true);assert.equal(state.starts.length,1);
  assert.equal(state.starts[0].options.timeInterval,12000); assert.equal(state.starts[0].options.pausesUpdatesAutomatically,false);
  assert.equal(state.starts[0].options.foregroundService.killServiceOnDestroy,true);
  assert.equal([...values.values()].some(value=>value.includes('rider-token')),false);
  await module.stopBackgroundDelivery();assert.equal(state.running,false);assert.equal(values.has('taskhub.delivery-tracking.active'),false);
});
test('headless samples use the latest real position and a pinned rider token, with throttling', async () => {
  const {state,module,owner} = setup(); await module.startBackgroundDelivery(owner);
  await state.callback({data:{locations:[{coords:{latitude:0,longitude:0}},{coords:point}]}});
  assert.equal(state.sends.length,1);assert.deepEqual(state.sends[0].data,point);
  assert.deepEqual(state.sends[0].options,{token:'rider-token',skipAuthRefresh:true,timeoutMs:10000});
  await module.sendBackgroundDeliveryLocation(point);assert.equal(state.sends.length,1);
});
test('logout or another account cannot send a delivery location with its credentials', async () => {
  const {state,module,owner} = setup();await module.startBackgroundDelivery(owner);
  state.session={ token:'customer-token',accountType:'user',user:{_id:'customer'} };state.principal='customer-token';
  await module.sendBackgroundDeliveryLocation(point);assert.equal(state.sends.length,0);assert.equal(state.running,false);
});
test('TRACKING_ENDED is persisted and prevents restarting from a stale active-delivery list', async () => {
  const {state,module,owner} = setup();await module.startBackgroundDelivery(owner);
  state.failure={status:409,body:{code:'TRACKING_ENDED'}};
  await module.sendBackgroundDeliveryLocation(point);assert.equal(state.running,false);assert.equal(await module.deliveryTrackingEnded(owner),true);
  assert.equal(await module.startBackgroundDelivery(owner),false);assert.equal(state.starts.length,1);
});
test('expired access tokens renew through the existing session owner only', async () => {
  const {state,module,owner} = setup();await module.startBackgroundDelivery(owner);
  state.failure={status:401};state.renew=true;
  await module.sendBackgroundDeliveryLocation(point);
  assert.equal(state.sends.length,2);assert.equal(state.sends[1].options.token,'renewed');assert.equal(state.running,true);
});
test('without a running refresh owner, an expired token stops tracking without signing out', async () => {
  const {state,module,owner} = setup();await module.startBackgroundDelivery(owner);state.failure={status:401};
  await module.sendBackgroundDeliveryLocation(point);assert.equal(state.running,false);assert.equal(state.session.token,'rider-token');assert.equal(state.sends.length,1);
});
test('transient failures keep the watcher; explicit delivery completion stops it', async () => {
  const {state,module,owner} = setup();await module.startBackgroundDelivery(owner);state.failure={status:0};
  await module.sendBackgroundDeliveryLocation(point);assert.equal(state.running,true);
  state.failure=null;await module.sendBackgroundDeliveryLocation(point);assert.equal(state.sends.length,2);
  await module.finishBackgroundDelivery(owner);assert.equal(state.running,false);assert.equal(await module.startBackgroundDelivery(owner),false);
});
test('background preparation migrates only the expected rider and preserves session data', async () => {
  const values = new Map([['taskhub.auth.token','secret'],['taskhub.auth.refresh-token','refresh'],['taskhub.auth.type','tasker'],['taskhub.auth.user',JSON.stringify({_id:'rider'})],['taskhub.auth.last-active',String(Date.now())]]), writes=[];
  const module = compile('../lib/auth/storage.ts', {
    'expo-secure-store': { AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 'device-only', getItemAsync: async key => values.get(key)??null, setItemAsync: async (key,value,options) => {values.set(key,value);writes.push({key,options});}, deleteItemAsync: async key => values.delete(key) },
    './session-inactivity': { sessionInactiveSince: () => false }, '@/lib/support-context': {supportIdentity: value => ({name:value.fullName,email:value.emailAddress})},
  });
  const before = [...values.entries()];assert.equal(await module.prepareBackgroundSession('wrong'),false);assert.equal(writes.length,0);
  assert.equal(await module.prepareBackgroundSession('rider'),true);assert.deepEqual([...values.entries()],before);
  assert.equal(writes.length,5);assert.ok(writes.every(value=>value.options.keychainAccessible==='device-only'));
  assert.equal(await module.saveTokens('new','new-refresh','wrong-token'),false);assert.equal(values.get('taskhub.auth.token'),'secret');
  await module.saveTokens('new','new-refresh','secret');assert.equal(values.get('taskhub.auth.token'),'new');
});
