import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import React from 'react';
import { act, create } from 'react-test-renderer';
const require = createRequire(import.meta.url), root=path.resolve(import.meta.dirname,'..'), query=require('@tanstack/react-query');
globalThis.IS_REACT_ACT_ENVIRONMENT=true;
function load(file,mocks={},cache=new Map()) {
 if(cache.has(file))return cache.get(file);
 const m={exports:{}};const code=ts.transpileModule(readFileSync(path.join(root,file),'utf8'),{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 new Function('require','module','exports',code)(name=>{
  if(name in mocks)return mocks[name];
  if(name.endsWith('.svg')||name.endsWith('.png'))return {__esModule:true,default:'Icon'};
  if(name.startsWith('@/components/')&&name!=='@/components/taskhub/task-actions-modal')return new Proxy({__esModule:true,default:()=>null},{get:(target,key)=>target[key]??(()=>null)});
  if(name.startsWith('@/')||name.startsWith('.')){const base=name.startsWith('@/')?name.slice(2):path.join(path.dirname(file),name);if(`@/${base.replaceAll('\\','/')}` in mocks)return mocks[`@/${base.replaceAll('\\','/')}`];const target=['.ts','.tsx'].map(ext=>base+ext).find(candidate=>existsSync(path.join(root,candidate)));if(target)return load(target,mocks,cache);}
  return require(name);
 },m,m.exports);cache.set(file,m.exports);return m.exports;
}
const model=load('lib/task-cancellation.ts');
test('reason codes, custom text and accurate refund messages follow the API contract',()=>{
 assert.deepEqual(model.CANCELLATION_REASONS.map(x=>x.value),['changed_mind','found_someone_else','not_needed','budget_issues','tasker_unresponsive','other']);
 assert.throws(()=>model.cancellationReasonValue('',''),/choose/);assert.throws(()=>model.cancellationReasonValue('other','  '),/enter/);
 assert.equal(model.cancellationReasonValue('other','  My circumstances changed.  '),'My circumstances changed.');
 assert.throws(()=>model.requireCancellationReason('a'.repeat(501)),/500/);
 assert.match(model.cancellationMessage(1200),/₦1,200.*returned to your wallet/);
 for(const value of [0,undefined,NaN])assert.doesNotMatch(model.cancellationMessage(value),/wallet|refunded/);
 for(const status of ['awaiting-confirmation','completed','cancelled','closed'])assert.equal(model.canCancelTask(status),false);
 assert.equal(model.canDeleteTask('awaiting-confirmation'),false);assert.equal(model.cancellationReasonLabel(null),null);
 assert.equal(model.cancellationReasonLabel('budget_issues'),'Budget issues');
});
async function setup(screen='app/task-details.tsx',status='open',role='user') {
 const state={task:{_id:'task',user:{_id:'owner',fullName:'Customer'},title:'Laundry',description:'Wash and dry the laundry.',budget:1000,status,bids:[],hireRequests:[],createdAt:new Date().toISOString()},requests:[],alerts:[],invalidations:[],failure:null};
 const client=new query.QueryClient({defaultOptions:{mutations:{retry:false,gcTime:0},queries:{retry:false,gcTime:0}}});
 const invalidate=client.invalidateQueries.bind(client);client.invalidateQueries=async options=>{state.invalidations.push(options.queryKey);return invalidate(options);};
 const primitive=Object.fromEntries(['View','Text','Pressable','TextInput','ScrollView','ActivityIndicator','KeyboardAvoidingView'].map(x=>[x,x]));
 const router={push(){},back(){},replace(){}};
 const mocks={
  react:React,'@tanstack/react-query':query,
  'react-native':{...primitive,Keyboard:{dismiss(){}},Modal:props=>props.visible?React.createElement('Modal',props,props.children):null,Dimensions:{get:()=>({width:390})},StyleSheet:{create:x=>x},Platform:{OS:'ios'},Alert:{alert:(...args)=>state.alerts.push(args)}},
  'react-native-keyboard-controller':{KeyboardAwareScrollView:'ScrollView'},'expo-image':{Image:'Image'},'expo-status-bar':{StatusBar:'StatusBar'},'@expo/vector-icons':{Ionicons:'Icon',MaterialCommunityIcons:'Icon'},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:0,bottom:0})},
  'expo-router':{router,useRouter:()=>router,useLocalSearchParams:()=>({id:'task',taskId:'task'})},
  '@/lib/auth/auth-context':{useAuth:()=>({accountType:role,user:{_id:'owner'}})},
  '@/lib/api/queries':{useTask:()=>({data:{task:state.task},refetch:async()=>{}}),useTaskMatches:()=>({data:{taskers:[]},refetch(){}}),useTaskerBids:()=>({data:{bids:[]},refetch(){}}),queryKeys:{task:id=>['tasks','detail',id]}},
  '@/components/taskhub/primary-button':{PrimaryButton:({label,onPress,disabled})=>React.createElement('Pressable',{onPress,disabled},React.createElement('Text',null,label))},
  '@/lib/task-identity-alert':{},'@/lib/image-picker':{},'@/lib/api/bids':{},'@/lib/api/chat':{},
  '@/lib/api/client':{api:{patch:async(url,body)=>{state.requests.push({url,body});if(state.failure)throw state.failure;state.task={...state.task,status:body.status};return {task:state.task,refundedAmount:1000};},delete:async(url)=>{state.requests.push({url,method:'DELETE'});if(state.failure)throw state.failure;return{};},post:async(url,body)=>{state.requests.push({url,body});return{};}}},
 };
 const Screen=load(screen,mocks).default;let tree;
 await act(async()=>{tree=create(React.createElement(query.QueryClientProvider,{client},React.createElement(Screen)));});
 const settle=()=>act(async()=>new Promise(done=>setTimeout(done,15)));
 const button=label=>tree.root.findAllByType('Pressable').findLast(x=>x.findAllByType('Text').some(text=>text.children.join('')===label));
 const tap=async label=>{const node=button(label);assert.ok(node,`missing ${label}`);assert.equal(!!node.props.disabled,false);await act(async()=>node.props.onPress());await settle();};
 const open=async()=>{
  if(screen.includes('track-task'))return tap('Cancel Task');
  await tap('Actions');const dismiss=tree.root.findByType('Modal').props.onDismiss;await tap('Cancel task');assert.equal(state.requests.length,0);await act(async()=>dismiss());await settle();
 };
 return{state,tree,button,tap,open,settle,api:load('lib/api/tasks.ts',mocks),close:async()=>{await act(async()=>tree.unmount());client.clear();}};
}
for(const screen of ['app/task-details.tsx','app/track-task.tsx']) {
 test(`${screen}: opening/keeping makes no request; confirming sends the selected code and reports the actual refund`,async()=>{
  const f=await setup(screen);try{
   await f.open();assert.equal(f.state.requests.length,0);assert.equal(f.button('Confirm Cancellation').props.disabled,true);
   await f.tap('Keep Task');assert.equal(f.state.requests.length,0);
   await f.open();await f.tap('Budget issues');await f.tap('Confirm Cancellation');
   assert.deepEqual(f.state.requests,[{url:'/api/tasks/task/status',body:{status:'cancelled',cancellationReason:'budget_issues'}}]);
   assert.match(f.state.alerts.at(-1)[1],/₦1,000.*wallet/);assert.ok(f.state.invalidations.some(key=>key[0]==='wallet'));
  }finally{await f.close();}
 });
 test(`${screen}: Others requires text and conflicts refresh state without showing success`,async()=>{
  const f=await setup(screen);try{
   await f.open();await f.tap('Others');assert.equal(f.button('Confirm Cancellation').props.disabled,true);
   await act(async()=>f.tree.root.findByProps({accessibilityLabel:'Your cancellation reason'}).props.onChangeText('  Plans changed  '));
   f.state.failure=Object.assign(new Error('Work has already been submitted. Review the task.'),{status:409});await f.tap('Confirm Cancellation');
   assert.equal(f.state.requests[0].body.cancellationReason,'Plans changed');assert.match(f.state.alerts.at(-1)[1],/already been submitted/);
   assert.ok(f.state.invalidations.some(key=>key[0]==='tasks'));assert.equal(f.state.alerts.some(x=>x[0]==='Task cancelled'),false);
  }finally{await f.close();}
 });
}
test('submitted work exposes neither cancellation nor deletion, and unsupported Boost is hidden',async()=>{
 const f=await setup('app/task-details.tsx','awaiting-confirmation');try{
  await f.tap('Actions');assert.equal(!!f.button('Cancel task'),false);assert.equal(!!f.button('Delete task'),false);assert.equal(!!f.button('Boost Task'),false);
 }finally{await f.close();}
});
test('API rejects a missing reason before sending and task reporting uses the structured endpoint',async()=>{
 const f=await setup();try{
  assert.throws(()=>f.api.changeTaskStatus('task','cancelled',' '),/choose/);assert.equal(f.state.requests.length,0);
  await f.api.reportTask('task','Payment Issue','Escrow needs review');assert.deepEqual(f.state.requests[0],{url:'/api/tasks/report',body:{targetType:'task',targetId:'task',reason:'Payment Issue',description:'Escrow needs review'}});
 }finally{await f.close();}
});

for(const screen of ['app/task-details.tsx','app/track-task.tsx'])test(`${screen}: legacy cancelled task has a customer cancellation message and no work action`,async()=>{
 const f=await setup(screen,'cancelled','tasker');try{
  assert.equal(f.tree.root.findAllByType('Text').some(x=>x.children.join('')==='Cancelled by the customer'),true);
  assert.equal(!!f.button('Start Task'),false);assert.equal(!!f.button('Cancel Task'),false);
 }finally{await f.close();}
});
test('a delete conflict shows the server message and refreshes submitted work',async()=>{
 const f=await setup();try{
  await f.tap('Actions');const dismiss=f.tree.root.findByType('Modal').props.onDismiss;await f.tap('Delete task');await act(async()=>dismiss());
  f.state.failure=Object.assign(new Error('Submitted work must be reviewed before deletion.'),{status:409});
  const confirmation=f.state.alerts.at(-1)[2].find(x=>x.text==='Delete');await act(async()=>confirmation.onPress());await f.settle();
  assert.match(f.state.alerts.at(-1)[1],/Submitted work/);assert.ok(f.state.invalidations.some(key=>key[0]==='tasks'));
 }finally{await f.close();}
});
test('the mobile task report screen sends a structured task report',async()=>{
 const f=await setup('app/report-issue.tsx');try{
  await f.tap('Submit Report');assert.equal(f.state.requests[0].url,'/api/tasks/report');assert.equal(f.state.requests[0].body.targetType,'task');assert.equal(f.state.requests[0].body.targetId,'task');
 }finally{await f.close();}
});
