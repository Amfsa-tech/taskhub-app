import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pushFixture,flush,response } from './helpers/expo-push-fixture.mjs';
const require=createRequire(import.meta.url);
test('initialization presents foreground banners but never adds custom confirmation UI or requests permission',async()=>{
 const f=pushFixture(),stop=f.api.initPush(),other=f.api.initPush();await flush();
 assert.equal(f.calls.length,0);assert.equal(f.responseListeners.size,1);assert.equal(f.receivedListeners.size,1);
 assert.deepEqual(await f.state.handler.handleNotification(),{shouldShowBanner:true,shouldShowList:true,shouldPlaySound:true,shouldSetBadge:false});
 stop();assert.equal(f.responseListeners.size,1);other();assert.equal(f.responseListeners.size,0);assert.equal(f.receivedListeners.size,0);
});
test('after sign-in Android creates a channel before the normal OS permission request and registers only an Expo token',async()=>{
 const f=pushFixture({os:'android',permissions:{status:'undetermined',canAskAgain:true}}),tokens=[];
 const stop=f.api.watchPushSubscriptionId(token=>tokens.push(token));await flush();
 assert.equal(f.calls[0][0],'channel');assert.equal(f.calls[1][0],'permission');assert.deepEqual(f.calls[2],['token',{projectId:'existing-eas-project'}]);assert.deepEqual(tokens,['ExponentPushToken[phone_token]']);stop();
});
test('previously declined permissions stay declined and unsupported/old binaries never block the app',async()=>{
 for(const options of [{permissions:{status:'denied',canAskAgain:false}},{device:false},{environment:'storeClient'},{unavailable:true},{os:'web'}]){
  const f=pushFixture(options),tokens=[],stop=f.api.watchPushSubscriptionId(token=>tokens.push(token));await flush();assert.deepEqual(tokens,[]);assert.equal(f.calls.some(call=>call[0]==='permission'),false);stop();
 }
});
test('native-token rotations are exchanged for Expo tokens and offline registration retries on foreground',async()=>{
 const f=pushFixture({offline:true}),tokens=[],stop=f.api.watchPushSubscriptionId(token=>tokens.push(token));await flush();assert.equal(tokens.length,0);
 f.state.offline=false;f.resume();await flush();assert.equal(tokens.at(-1),'ExponentPushToken[phone_token]');
 f.state.token='ExpoPushToken[rotated_token]';f.rotate();await flush();assert.equal(tokens.at(-1),'ExpoPushToken[rotated_token]');assert.ok(!tokens.includes('native-token-not-an-expo-token'));stop();
});
test('a late token cannot register after logout, and all token/state observers are removed',async()=>{
 let resolve;const pendingToken=new Promise(done=>{resolve=done;});const f=pushFixture({pendingToken}),tokens=[],stop=f.api.watchPushSubscriptionId(token=>tokens.push(token));await flush();stop();resolve({data:'ExponentPushToken[late_token]'});await flush();assert.deepEqual(tokens,[]);assert.equal(f.tokenListeners.size,0);assert.equal(f.appListeners.size,0);
});
test('cold-start taps wait for navigation/authentication, are handled once, and the stored response is cleared',async()=>{
 const tap=response('cold-task',{taskId:'task-1',type:'bid_selection_reminder'});const f=pushFixture({lastResponse:tap}),stop=f.api.initPush();await flush();assert.deepEqual(f.routes,[]);
 f.api.setPushNavigationReady(true);f.tap(tap);await flush();assert.deepEqual(f.routes,[{pathname:'/task-details',params:{id:'task-1',tab:'bids'}}]);assert.equal(f.calls.filter(call=>call[0]==='clearResponse').length,1);stop();
});

test('queued taps wait until entry and login redirects have finished',()=>{
 const {api}=pushFixture();
 for(const pathname of ['', '/', '/splash', '/login-form', '/otp', '/google-complete-signup']) assert.equal(api.isPushNavigationPathReady(pathname),false);
 for(const pathname of ['/home','/task-details','/chat']) assert.equal(api.isPushNavigationPathReady(pathname),true);
});
test('foreground message/task events refresh the right API caches',async()=>{
 const f=pushFixture(),stop=f.api.initPush();f.receive({conversationId:'conversation-1'});f.receive({taskId:'task-1'});
 assert.ok(f.invalidations.some(key=>key[0]==='notifications'));assert.ok(f.invalidations.some(key=>key[0]==='chat'));assert.ok(f.invalidations.some(key=>key[0]==='tasks'));assert.ok(f.invalidations.some(key=>key[0]==='bids'));stop();
});
test('native configuration uses Expo notifications and preserves app identifiers and Firebase input',()=>{
 const config=JSON.parse(readFileSync(new URL('../app.json',import.meta.url),'utf8')).expo,configure=require('../app.config.js');
 assert.ok(config.plugins.some(plugin=>Array.isArray(plugin)&&plugin[0]==='expo-notifications'));assert.ok(!JSON.stringify(config).toLowerCase().includes('onesignal'));
 const actual=configure({config});assert.equal(actual.ios.bundleIdentifier,'com.amfsatech.taskhub');assert.equal(actual.android.package,'com.taskhub.connect');assert.equal(actual.android.googleServicesFile,config.android.googleServicesFile);
});

test('role-targeted taps switch before opening, while legacy taps retain the current role',async()=>{
 const f=pushFixture();f.api.initPush();f.api.setPushNavigationReady(true);
 let finish;const calls=[];
 f.api.setPushRoleResolver(async role=>{calls.push(role);await new Promise(resolve=>finish=resolve)});
 f.tap(response('role-switch',{recipientRole:'user',taskId:'customer-task'}));
 assert.deepEqual(calls,['user']);assert.equal(f.routes.length,0);
 f.tap(response('role-switch',{recipientRole:'user',taskId:'customer-task'}));
 assert.equal(calls.length,1);finish();await flush();
 assert.equal(f.routes[0].params.id,'customer-task');
 f.tap(response('legacy-task',{taskId:'legacy-task'}));
 assert.equal(calls.length,1);assert.equal(f.routes[1].params.id,'legacy-task');
});

test('a failed role switch never opens or consumes the destination, and can be retried',async()=>{
 const f=pushFixture();f.api.initPush();f.api.setPushNavigationReady(true);
 f.api.setPushRoleResolver(async()=>{throw new Error('Offline')});
 f.tap(response('failed-role',{recipientRole:'user',taskId:'customer-task'}));await flush();
 assert.equal(f.routes.length,0);assert.equal(f.calls.filter(c=>c[0]==='clearResponse').length,0);
 const alert=f.calls.find(c=>c[0]==='alert');assert.ok(alert);
 f.api.setPushRoleResolver(async()=>{});alert[3].find(b=>b.text==='Retry').onPress();await flush();assert.equal(f.routes[0].params.id,'customer-task');
});
test('different notification taps serialize account switches',async()=>{
 const f=pushFixture();f.api.initPush();f.api.setPushNavigationReady(true);const roles=[],release=[];
 f.api.setPushRoleResolver(role=>{roles.push(role);return new Promise(r=>release.push(r))});
 f.tap(response('first-role',{recipientRole:'user',taskId:'first'}));f.tap(response('second-role',{recipientRole:'tasker',taskId:'second'}));
 assert.deepEqual(roles,['user']);release[0]();await flush();assert.deepEqual(roles,['user','tasker']);assert.equal(f.routes[0].params.id,'first');release[1]();await flush();assert.equal(f.routes[1].params.id,'second');
});
