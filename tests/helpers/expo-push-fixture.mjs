import { readFileSync } from 'node:fs';
import ts from 'typescript';
export function pushFixture(options={}) {
 const state={os:'ios',permissions:{status:'granted',canAskAgain:true},token:'ExponentPushToken[phone_token]',device:true,environment:'standalone',lastResponse:null,...options};
 const calls=[],routes=[],invalidations=[],responseListeners=new Set(),receivedListeners=new Set(),tokenListeners=new Set(),appListeners=new Set();
 const sdk={DEFAULT_ACTION_IDENTIFIER:'default',AndroidImportance:{HIGH:4},
  setNotificationHandler:handler=>{state.handler=handler;},
  setNotificationChannelAsync:async(...args)=>calls.push(['channel',...args]),
  getPermissionsAsync:async()=>state.permissions,
  requestPermissionsAsync:async()=>{calls.push(['permission']);state.permissions={status:'granted',canAskAgain:true};return state.permissions;},
  getExpoPushTokenAsync:async options=>{calls.push(['token',options]);if(state.offline)throw new Error('offline');return state.pendingToken??{data:state.token};},
  addPushTokenListener:fn=>{tokenListeners.add(fn);return{remove:()=>tokenListeners.delete(fn)};},
  addNotificationResponseReceivedListener:fn=>{responseListeners.add(fn);return{remove:()=>responseListeners.delete(fn)};},
  addNotificationReceivedListener:fn=>{receivedListeners.add(fn);return{remove:()=>receivedListeners.delete(fn)};},
  getLastNotificationResponseAsync:async()=>state.lastResponse,
  clearLastNotificationResponseAsync:async()=>{calls.push(['clearResponse']);state.lastResponse=null;},
 };
 const native={Alert:{alert:(...args)=>calls.push(['alert',...args])},Platform:{OS:state.os},AppState:{currentState:'active',addEventListener:(_,fn)=>{appListeners.add(fn);return{remove:()=>appListeners.delete(fn)};}}};
 const mocks={
  'expo-constants':{__esModule:true,default:{executionEnvironment:state.environment,easConfig:{projectId:'existing-eas-project'}}},
  'react-native':native,'expo-device':{isDevice:state.device},
  '@/lib/query-client':{queryClient:{invalidateQueries:async value=>invalidations.push(value.queryKey)}},
  'expo-router':{router:{push:route=>routes.push(route)}},
 };
 const compiled=ts.transpileModule(readFileSync(new URL('../../lib/push.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const module={exports:{}};
 new Function('require','module','exports',compiled)(name=>{
  if(name==='expo-notifications'){if(state.unavailable)throw new Error('not in binary');return sdk;}
  if(name in mocks)return mocks[name];throw new Error('Unexpected dependency: '+name);
 },module,module.exports);
 return{api:module.exports,state,calls,routes,invalidations,responseListeners,receivedListeners,tokenListeners,appListeners,
  tap:response=>{for(const listener of responseListeners)listener(response);},
  receive:data=>{for(const listener of receivedListeners)listener({request:{content:{data}}});},
  rotate:()=>{for(const listener of tokenListeners)listener({type:'ios',data:'native-token-not-an-expo-token'});},
  resume:()=>{for(const listener of appListeners)listener('active');},
 };
}
export const flush=()=>new Promise(resolve=>setImmediate(resolve));
export const response=(id,data)=>({actionIdentifier:'default',notification:{request:{identifier:id,content:{data}}}});
