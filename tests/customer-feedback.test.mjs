import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';
const require = createRequire(import.meta.url);
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
function load(file, mocks = {}) {
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName:file, compilerOptions: { jsx:ts.JsxEmit.ReactJSX, module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020 } }).outputText;
  new Function('require','module','exports',code)(name => mocks[name] ?? require(name), module, module.exports);
  return module.exports;
}

test('the reported legacy listings are hidden without hiding real tasks with the same titles', () => {
  const {taskIsAvailable,withTaskDeadline} = load('lib/task-deadline.ts');
  for (const _id of ['6a73dc8a87bf0cb149b748bb','6a73db5287bf0cb149b7483a','6a73daae87bf0cb149b74797']) {
    const task = {_id,status:'open'};
    assert.equal(taskIsAvailable(task), false);
    assert.equal(withTaskDeadline(task).status, 'open', 'owner history and saved status remain intact');
  }
  assert.equal(taskIsAvailable({_id:'real',title:'Laptop Repair Needed Today',status:'open'}),true);
  assert.equal(taskIsAvailable({status:'open',isDemo:true}),false);
});

test('a task receipt resolves to its payout while a fee receipt stays a fee', () => {
  const {taskReceiptReference,receiptPresentation} = load('lib/receipt-presentation.ts');
  const id='6b1bbe1533629ec05749994c';
  assert.equal(taskReceiptReference(id,true),`ESC-REL-${id}`);
  assert.equal(taskReceiptReference(id,false),id);
  assert.deepEqual(receiptPresentation({purpose:'escrow_release',amount:900,taskerReceived:900,provider:'system'}),{amount:900,amountLabel:'Tasker payout',method:'Task escrow'});
  assert.equal(receiptPresentation({purpose:'platform_fee',amount:100,taskerReceived:900}).amount,100);
  assert.equal(receiptPresentation({purpose:'escrow_release',amount:900,taskerReceived:0}).amount,0);
  assert.equal(receiptPresentation({purpose:'wallet_funding',provider:'flutterwave'}).method,'flutterwave');
  assert.equal(receiptPresentation({provider:'system'}).method,undefined);
});

test('QoreID rejects expired sessions and normalizes optional Nigerian phones', () => {
  const {qoreidSessionToken,qoreidPhone}=load('lib/qoreid-input.ts');
  assert.equal(qoreidPhone('0801 234 5678'),'+2348012345678');
  assert.equal(qoreidPhone('2348012345678'),'+2348012345678');
  assert.equal(qoreidPhone('+44 7911 123456'),'+447911123456');
  assert.equal(qoreidPhone('not a phone'),undefined);
  assert.throws(()=>qoreidSessionToken({sdkSessionToken:'abc',expiresAt:'2026-01-01'},Date.parse('2026-02-01')),/expired/);
  assert.throws(()=>qoreidSessionToken({sdkSessionToken:' '}),/secure session/);
  assert.equal(qoreidSessionToken({sdkSessionToken:' abc ',expiresAt:null}),'abc');
});

test('inactivity expires at seven days, not after a daily access-token expiry', () => {
  const {sessionInactiveSince,SESSION_INACTIVITY_MS}=load('lib/auth/session-inactivity.ts');
  const now=Date.parse('2026-12-12T12:00:00Z');
  assert.equal(sessionInactiveSince(String(now-86400000),now),false);
  assert.equal(sessionInactiveSince(String(now-SESSION_INACTIVITY_MS+1),now),false);
  assert.equal(sessionInactiveSince(String(now-SESSION_INACTIVITY_MS),now),true);
  assert.equal(sessionInactiveSince(null,now),false);
});

test('work sheets scroll above the keyboard and provide keyboard dismissal without losing the draft', async () => {
  let dismissed=0,closed=0;
  const rn=Object.fromEntries(['Modal','KeyboardAvoidingView','Pressable','ScrollView','Text','View'].map(k=>[k,k]));
  rn.Platform={OS:'ios'};rn.StyleSheet={create:x=>x,absoluteFill:{position:'absolute'}};rn.Keyboard={dismiss:()=>dismissed++};
  const {KeyboardFormSheet,workNoteStyle}=load('components/taskhub/keyboard-form-sheet.tsx',{'react-native':rn,'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:47,bottom:34})}});
  let tree;await act(async()=>{tree=create(React.createElement(KeyboardFormSheet,{visible:true,onClose:()=>closed++},React.createElement('TextInput',{value:'My completed work',style:workNoteStyle})));});
  assert.equal(tree.root.findByType('KeyboardAvoidingView').props.behavior,'padding');
  assert.equal(tree.root.findByType('ScrollView').props.keyboardShouldPersistTaps,'handled');
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Hide keyboard'}).props.onPress());
  assert.equal(dismissed,1);assert.equal(closed,0);
  assert.equal(tree.root.findByType('TextInput').props.value,'My completed work');
  assert.equal(workNoteStyle.textAlign,'left');assert.equal(workNoteStyle.textAlignVertical,'top');assert.equal(workNoteStyle.letterSpacing,0);
  await act(async()=>tree.unmount());
});

function clientFixture() {
  return load('lib/api/client.ts',{
    '@/lib/support-context':{captureSupportRequest(){},clearSupportIssue(){},getSupportScope:()=> 'test'},
    '@/lib/device-model':{signInDeviceHeaders:()=>({})},'@/lib/config':{API_BASE_URL:'https://api.example.invalid'},
  });
}

test('late expired-token responses reuse a renewed token without rotating again', async () => {
  const original=globalThis.fetch;const client=clientFixture();let resolve,refreshes=0;const bearers=[];
  try {
    client.setApiToken('old');client.setAuthRefreshHandler(async()=>{refreshes++;return null});
    globalThis.fetch=async(_,options)=>{bearers.push(options.headers.Authorization);if(bearers.length===1)return new Promise(done=>{resolve=done});return new Response('{"ok":true}',{status:200});};
    const request=client.api.get('/api/me');
    client.setApiToken('renewed',true);resolve(new Response('{}',{status:401}));
    assert.deepEqual(await request,{ok:true});assert.equal(refreshes,0);assert.deepEqual(bearers,['Bearer old','Bearer renewed']);
  } finally {globalThis.fetch=original;}
});

test('a late response from another account never refreshes or clears the new account', async () => {
  const original=globalThis.fetch;const client=clientFixture();let resolve,refreshes=0;
  try {
    client.setApiToken('customer');client.setAuthRefreshHandler(async()=>{refreshes++;return null});
    globalThis.fetch=()=>new Promise(done=>{resolve=done});
    const request=client.api.get('/api/me');client.setApiToken('tasker');resolve(new Response('{}',{status:401}));
    await assert.rejects(request,error=>error.code==='session_changed');assert.equal(refreshes,0);assert.equal(client.getApiToken(),'tasker');
  } finally {globalThis.fetch=original;}
});


test('an account switch cannot borrow an old in-flight session renewal', async () => {
  const original=globalThis.fetch, client=clientFixture();let finishOld,finishNew,refreshes=0;
  try {
    globalThis.fetch=async()=>new Response('{}',{status:401});
    client.setApiToken('customer');
    client.setAuthRefreshHandler(()=>{refreshes++;return new Promise(done=>{if(refreshes===1)finishOld=done;else finishNew=done;});});
    const oldRequest=client.api.get('/api/me');
    await new Promise(done=>setImmediate(done));
    client.setApiToken('tasker');
    const newRequest=client.api.get('/api/me');
    await new Promise(done=>setImmediate(done));
    assert.equal(refreshes,2);
    const oldRejected=assert.rejects(oldRequest,error=>error.code==='session_changed');finishOld(null);await oldRejected;
    const newRejected=assert.rejects(newRequest,error=>error.status===401);finishNew(null);await newRejected;
    assert.equal(client.getApiToken(),'tasker');
  } finally {globalThis.fetch=original;}
});

test('a late refresh cannot overwrite credentials saved by a role switch', async () => {
  const map=new Map();
  const inactive=load('lib/auth/session-inactivity.ts');
  const store=load('lib/auth/storage.ts',{
    'expo-secure-store':{getItemAsync:async key=>map.get(key)??null,setItemAsync:async(key,value)=>{map.set(key,value)},deleteItemAsync:async key=>{map.delete(key)}},
    './session-inactivity':inactive,'@/lib/support-context':{supportIdentity:()=>({name:'Test',email:'test@example.invalid'})},
  });
  await store.saveSession({token:'customer',refreshToken:'customer-refresh',accountType:'user',user:null});
  const switched=store.saveSession({token:'tasker',refreshToken:'tasker-refresh',accountType:'tasker',user:null});
  const stale=store.saveTokens('late-customer','late-refresh','customer');
  await switched;assert.equal(await stale,false);
  assert.equal((await store.loadSession()).token,'tasker');assert.equal(await store.loadRefreshToken(),'tasker-refresh');
  map.set('taskhub.auth.last-active',String(Date.now()-inactive.SESSION_INACTIVITY_MS-1));
  assert.equal(await store.loadSession(),null);assert.equal(await store.loadRefreshToken(),null);
});

test('bank selection searches actual bank names and keeps the selected bank after clearing the search', async () => {
  const rn=Object.fromEntries(['ActivityIndicator','Modal','Pressable','ScrollView','Text','TextInput','View'].map(k=>[k,k]));
  rn.StyleSheet={create:x=>x};rn.Alert={alert(){}};
  const mocks={
    'react-native':rn,'expo-router':{useRouter:()=>({back(){}})},'expo-status-bar':{StatusBar:'StatusBar'},
    '@expo/vector-icons':{Ionicons:'Icon',MaterialCommunityIcons:'Icon'},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0})},
    '@tanstack/react-query':{useQueryClient:()=>({}),useMutation:()=>({isPending:false,reset(){}})},
    '@/lib/auth/auth-context':{useAuth:()=>({accountType:'tasker'})},'@/lib/task-kyc':{},'@/lib/task-identity-alert':{},'@/lib/api/wallet':{},'@/lib/api/client':{},
    '@/lib/api/queries':{useTaskerBankAccount:()=>({data:{data:null}}),useSavedBankAccounts:()=>({data:{data:[]}}),useBanks:()=>({data:{data:[{code:'1',name:'Access Bank'},{code:'2',name:'Zenith Bank'}]}})},
    '@/components/taskhub/keyboard-form-sheet':{KeyboardFormSheet:({visible,children})=>visible?React.createElement('Sheet',null,children):null},
  };
  const {default:Bank}=load('app/bank-account.tsx',mocks);let tree;
  const press=async label=>{const button=tree.root.findAllByType('Pressable').find(node=>node.findAllByType('Text').some(text=>text.children.join('')===label));assert.ok(button,label);await act(async()=>button.props.onPress());};
  await act(async()=>{tree=create(React.createElement(Bank));});
  await press('Add bank account');await press('Select your bank');
  await act(async()=>tree.root.findByProps({accessibilityLabel:'Search banks'}).props.onChangeText(' zEnItH '));
  const sheet=tree.root.findByType('Sheet');assert.match(JSON.stringify(sheet.toJSON?.()||sheet.findAllByType('Text').map(t=>t.children.join(''))),/Zenith Bank/);
  assert.equal(sheet.findAllByType('Text').some(t=>t.children.join('')==='Access Bank'),false);
  await press('Zenith Bank');assert.equal(tree.root.findAllByType('Sheet').length,0);
  await press('Zenith Bank');assert.equal(tree.root.findByProps({accessibilityLabel:'Search banks'}).props.value,'');
  await act(async()=>tree.unmount());
});

test('background and foreground requests share one renewal, and a mode switch invalidates its result', async () => {
  const original = globalThis.fetch, client = clientFixture();
  let resolve, renewals = 0;
  try {
    client.setApiToken('rider');
    client.setAuthRefreshHandler(() => { renewals++;return new Promise(done => {resolve=done;}); });
    globalThis.fetch = async (_, options) => new Response('{}', {status: options.headers.Authorization === 'Bearer renewed' ? 200 : 401});
    const background = client.refreshApiToken('rider');
    const foreground = client.api.get('/api/me');
    await new Promise(done => setImmediate(done));assert.equal(renewals, 1);
    client.setApiToken('renewed', true);resolve('renewed');
    assert.equal(await background, 'renewed');await foreground;
    const late = client.refreshApiToken('renewed');
    client.setApiToken('customer');resolve('stale-rider');
    assert.equal(await late, null);assert.equal(await client.refreshApiToken('renewed'), null);
    assert.equal(client.getApiToken(), 'customer');
  } finally { globalThis.fetch = original; }
});
