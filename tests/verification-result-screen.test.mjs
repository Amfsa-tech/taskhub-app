import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import React from 'react';
import {act,create} from 'react-test-renderer';
import ts from 'typescript';
const require=createRequire(import.meta.url),root=path.resolve(import.meta.dirname,'..');
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
function load(relative,mocks={},cache=new Map()) {
  if(cache.has(relative))return cache.get(relative);
  const code=ts.transpileModule(readFileSync(path.join(root,relative),'utf8'),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  const module={exports:{}};
  new Function('require','module','exports',code)(name=>name in mocks?mocks[name]:name.endsWith('.svg')?{__esModule:true,default:'Icon'}:name.startsWith('@/')?load(name.slice(2)+'.ts',mocks,cache):require(name),module,module.exports);
  cache.set(relative,module.exports);return module.exports;
}


async function mountScreen(t,{platformReturn='cancel',platform='ios',statuses=[{status:'approved',isVerified:true}],networkError=false,providersState={data:{anyEnabled:true,providers:[{key:'qoreid',enabled:true},{key:'didit',enabled:true}]}},disabledAtStart=false,captureResult='completed',nativeUnavailable=false}={}) {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:0});
  const record={data:{success:true,data:{status:'not_started',isVerified:false}},isLoading:false,isError:false,isRefetching:false};
  record.refetch=async()=>({data:record.data});
  // Deliberately stale; the screen must wait for the primary KYC result.
  const account={data:{data:{isVerified:true}},isLoading:false,isError:false,isRefetching:false,refetch:async()=>({})};
  let calls=0,profileRefreshes=0,sessionCalls=0,providerChecks=0;const listeners=new Set(),alerts=[],handoffs=[],launches=[],failures=[];
  const auth={accountType:'tasker',refreshProfile:async()=>{profileRefreshes++}};
  const subscribers=new Set();
  const subscribe=fn=>{subscribers.add(fn);return()=>subscribers.delete(fn)};
  const client={setQueryData(key,update){const target=key[0]==='kyc'?record:account;target.data=typeof update==='function'?update(target.data):update;for(const fn of [...subscribers])fn();}};
  const mocks={
    'react-native':{Platform:{OS:platform},View:'View',Text:'Text',Pressable:'Pressable',ScrollView:'ScrollView',ActivityIndicator:'ActivityIndicator',StyleSheet:{create:v=>v},AppState:{addEventListener:(_,fn)=>{listeners.add(fn);return{remove:()=>listeners.delete(fn)}}},Alert:{alert:(...args)=>alerts.push(args)}},
    '@expo/vector-icons':{Ionicons:'Icon'},'expo-router':{useRouter:()=>({replace(){}})},'expo-status-bar':{StatusBar:'StatusBar'},
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({bottom:0})},'expo-web-browser':{openBrowserAsync:async()=>({type:platformReturn})},
    '@tanstack/react-query':{useQueryClient:()=>client,useMutation:options=>({isPending:false,mutate:async input=>{try{const data=await options.mutationFn(input);await options.onSuccess?.(data)}catch(error){options.onError?.(error)}}})},
    '@/components/taskhub/screen-header':{ScreenHeader:()=>null},'@/components/taskhub/support-contact':{SupportContactButton:()=>React.createElement('Text',{},'Contact Support')},
    '@/lib/api/queries':{useVerificationStatus:()=>{React.useSyncExternalStore(subscribe,()=>account.data);return account},useKycStatus:()=>{React.useSyncExternalStore(subscribe,()=>record.data);return record},queryKeys:{kycStatus:()=>['kyc','status'],verificationStatus:()=>['verification-status']}},
    '@/lib/api/client':{ApiError:class ApiError extends Error {}},
    '@/hooks/use-kyc-providers':{useKycProviders:()=>({...providersState,refetch:async()=>{},checkEnabled:async()=>{providerChecks++;if(disabledAtStart)throw Error('This verification option is currently unavailable.');}})},
     '@/lib/native-kyc':{prepareNativeKyc:provider=>{if(nativeUnavailable)throw Error('Please install the latest TaskHub app build.');return {dispose(){},launch:async()=>{launches.push(provider);return captureResult}}}},
    '@/lib/auth/auth-context':{useAuth:()=>auth},
    '@/lib/api/kyc':{initiateNinKyc:async()=>{sessionCalls++;return{data:{sdkSessionToken:'single-use-token',clientReference:'attempt-1'}}},reportKycFailure:async(...args)=>failures.push(args),createDiditKycSession:async()=>{sessionCalls++;return{data:{url:'https://verification.example.invalid/session'}}},getKycStatus:async signal=>{
      assert.equal(signal.aborted,false);calls++;if(networkError)throw Error('offline');return{data:statuses[Math.min(calls-1,statuses.length-1)]};
    }},
  };
  const Screen=load('app/nin-verification.tsx',mocks).default;
  let renderer;await act(async()=>{renderer=create(React.createElement(Screen))});
  const text=()=>JSON.stringify(renderer.toJSON());
  assert.doesNotMatch(text(),/Identity Verified/);
  const button=name=>renderer.root.findAllByType('Pressable').find(node=>node.findAllByType('Text').some(text=>text.props.children===name));
  const start=()=>act(async()=>button('Document Upload (Didit)').props.onPress());
  return{renderer,text,button,start,sessionCalls:()=>sessionCalls,providerChecks:()=>providerChecks,record,account,alerts,handoffs,launches,failures,calls:()=>calls,profileRefreshes:()=>profileRefreshes,appState:state=>act(async()=>{for(const fn of [...listeners])fn(state)})};
}
for(const status of ['approved','under_review','rejected'])test(`mobile uses primary backend ${status} after native capture closes`,async t=>{
  const message='The document could not be read.';
  const fixture=await mountScreen(t,{statuses:[{status,isVerified:status==='approved',message,resubmissionAllowed:false}]});
  await fixture.start();
  assert.match(fixture.text(),status==='approved'?/Identity Verified/:status==='under_review'?/Your verification is under review/:/The document could not be read/);
  assert.equal(fixture.profileRefreshes(),status==='approved'?1:0);
  assert.equal(fixture.button('Retry with QoreID'),undefined);assert.equal(fixture.button('Retry with Didit'),undefined);
  await act(async()=>t.mock.timers.tick(180000));assert.equal(fixture.calls(),1);
  await act(async()=>fixture.renderer.unmount());
});
test('mobile shows submitted while pending, then duplicate support without retry even if permission is contradictory',async t=>{
  const fixture=await mountScreen(t,{statuses:[{status:'pending',isVerified:false},{status:'rejected',isVerified:false,decisionCode:'duplicate_identity',isDuplicate:true,resubmissionAllowed:true,message:'This identity is already linked to another account.'}]});
  await fixture.start();assert.match(fixture.text(),/Verification submitted. Checking your result/);assert.doesNotMatch(fixture.text(),/Identity Verified/);
  await act(async()=>t.mock.timers.tick(4000));assert.match(fixture.text(),/This identity is already linked/);assert.match(fixture.text(),/Contact Support/);assert.equal(fixture.button('Retry with QoreID'),undefined);assert.equal(fixture.button('Retry with Didit'),undefined);
  assert.equal(fixture.record.data.data.isVerified,false);
  await act(async()=>fixture.renderer.unmount());
});

test('mobile name mismatch shows the server explanation and support without another capture attempt',async t=>{
  const fixture=await mountScreen(t,{statuses:[{status:'rejected',isVerified:false,decisionCode:'name_mismatch',isNameMismatch:true,resubmissionAllowed:false,message:'The name on your government ID does not match your TaskHub account. Our support team will contact you.'}]});
  await fixture.start();
  assert.match(fixture.text(),/Our support team will contact you/);
  assert.match(fixture.text(),/Contact Support/);
  assert.equal(fixture.button('Retry with QoreID'),undefined);
  assert.equal(fixture.button('Retry with Didit'),undefined);
  assert.equal(fixture.calls(),1);
  await act(async()=>fixture.renderer.unmount());
});
for(const networkError of [false,true])test(networkError?'mobile network failure stays processing':'mobile stops checking after 90 seconds',async t=>{
  const fixture=await mountScreen(t,{networkError,statuses:[{status:'in_progress',isVerified:false}]});
  await fixture.start();if(!networkError)await act(async()=>t.mock.timers.tick(90000));
  assert.match(fixture.text(),/Your verification is still processing. You can refresh this page later./);assert.doesNotMatch(fixture.text(),/Identity Verified/);assert.equal(fixture.button('Retry with QoreID'),undefined);assert.equal(fixture.button('Retry with Didit'),undefined);
  const count=fixture.calls();await act(async()=>t.mock.timers.tick(90000));assert.equal(fixture.calls(),count);
  await act(async()=>fixture.renderer.unmount());
});
test('Android checks backend results when native capture completes without a browser handoff',async t=>{
 const fixture=await mountScreen(t,{platform:'android',statuses:[{status:'under_review',isVerified:false}]});
 await fixture.start();assert.equal(fixture.calls(),1);assert.deepEqual(fixture.launches,['didit']);assert.deepEqual(fixture.handoffs,[]);
 await act(async()=>fixture.renderer.unmount());
});

test('unmounting the mobile verification screen cancels subsequent checks',async t=>{
  const fixture=await mountScreen(t,{statuses:[{status:'pending',isVerified:false}]});await fixture.start();assert.equal(fixture.calls(),1);
  await act(async()=>fixture.renderer.unmount());await act(async()=>t.mock.timers.tick(180000));assert.equal(fixture.calls(),1);
});

for (const platform of ['ios','android']) test(`QoreID is first on ${platform} and retries through the native SDK`,async t=>{
  const fixture=await mountScreen(t,{platform,statuses:[{status:'rejected',isVerified:false,resubmissionAllowed:true}]});
  assert.ok(fixture.text().indexOf('NIN Verification (QoreID)') < fixture.text().indexOf('Document Upload (Didit)'));
  await fixture.start();
  assert.ok(fixture.button('Retry with Didit'));
  await act(async()=>fixture.button('Retry with QoreID').props.onPress());
  assert.deepEqual(fixture.handoffs,[]);assert.deepEqual(fixture.launches,['didit','qoreid']);
  await act(async()=>fixture.renderer.unmount());
});


for (const [qoreid, didit] of [[true, false], [false, true], [false, false]]) {
  test(`mobile offers only enabled providers (QoreID ${qoreid}, Didit ${didit})`, async t => {
    const fixture = await mountScreen(t, { providersState: { data: {
      anyEnabled: qoreid || didit,
      providers: [{ key: 'qoreid', enabled: qoreid }, { key: 'didit', enabled: didit }],
    } } });
    assert.equal(Boolean(fixture.button('NIN Verification (QoreID)')), qoreid);
    assert.equal(Boolean(fixture.button('Document Upload (Didit)')), didit);
    if (!qoreid && !didit) assert.match(fixture.text(), /temporarily unavailable/);
    await act(async () => fixture.renderer.unmount());
  });
}

for (const providersState of [{ isPending: true }, { isError: true }]) {
  test(`mobile handles provider ${providersState.isPending ? 'loading' : 'failure'} without launching capture`, async t => {
    const fixture = await mountScreen(t, { providersState });
    assert.equal(fixture.button('NIN Verification (QoreID)'), undefined);
    assert.equal(fixture.button('Document Upload (Didit)'), undefined);
    assert.match(fixture.text(), providersState.isPending ? /Loading verification options/ : /Could not load verification options/);
    await act(async () => fixture.renderer.unmount());
  });
}

test('mobile rechecks a provider before launch and blocks a newly disabled option', async t => {
  const fixture = await mountScreen(t, { disabledAtStart: true });
  await fixture.start();
  assert.equal(fixture.providerChecks(), 1);
  assert.equal(fixture.sessionCalls(), 0);
  assert.match(JSON.stringify(fixture.alerts), /currently unavailable/);
  await act(async () => fixture.renderer.unmount());
});

for(const provider of ['didit','qoreid'])test(`native ${provider} cancellation stays unverified and never opens a website`,async t=>{
 const fixture=await mountScreen(t,{captureResult:'cancelled'});
 await act(async()=>fixture.button(provider==='didit'?'Document Upload (Didit)':'NIN Verification (QoreID)').props.onPress());
 assert.doesNotMatch(fixture.text(),/Identity Verified/);assert.deepEqual(fixture.handoffs,[]);assert.equal(fixture.calls(),0);
 assert.equal(fixture.failures.length,provider==='qoreid'?1:0);
 await act(async()=>fixture.renderer.unmount());
});
test('an older binary does not create a backend session or redirect to the website',async t=>{
 const fixture=await mountScreen(t,{nativeUnavailable:true});await fixture.start();
 assert.equal(fixture.sessionCalls(),0);assert.deepEqual(fixture.handoffs,[]);assert.match(JSON.stringify(fixture.alerts),/latest TaskHub app build/);
 await act(async()=>fixture.renderer.unmount());
});
