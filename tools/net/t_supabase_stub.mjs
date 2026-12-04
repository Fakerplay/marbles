// The Supabase adapter against a stub that offers exactly the calls the documentation and the published client show:
//   new RealtimeClient(endpoint,{params:{apikey},heartbeatCallback}), client.channel(name,{config}), client.removeChannel(ch), client.disconnect()
//   channel.on('broadcast',{event},cb), channel.on('presence',{event:'sync'},cb), channel.subscribe(cb(status,err)),
//   channel.track(payload) -> 'ok', channel.presenceState() -> {key:[{presence_ref,...payload}]}, channel.send({type:'broadcast',event,payload}) -> 'ok', channel.teardown()
// This proves only that the adapter is consistent with what was read. It says nothing about a real project.
import {supabaseTransport} from '../../src/net_supabase.js';
import {createRoom} from '../../src/net.js';
import {realClock,makeStorage,toyNew} from './_harness.mjs';

const server={channels:new Map(),clients:[],calls:[]};   // topic -> Set of stub channels
class StubChannel{
  constructor(client,topic,params){this.client=client;this.topic=topic;this.params=params;this.b=[];this.joined=false;this.cb=null;this.tracked=null}
  on(type,filter,cb){server.calls.push('on:'+type+':'+filter.event);this.b.push({type,filter,cb});return this}
  subscribe(cb){server.calls.push('subscribe');this.cb=cb;
    setTimeout(()=>{if(this.client.failJoin){cb('CHANNEL_ERROR',new Error('refused'));return}
      this.joined=true;if(!server.channels.has(this.topic))server.channels.set(this.topic,new Set());server.channels.get(this.topic).add(this);cb('SUBSCRIBED')},5);return this}
  _sync(){for(const c of server.channels.get(this.topic)||[])for(const x of c.b)if(x.type==='presence'&&x.filter.event==='sync')setTimeout(()=>x.cb(),1)}
  async track(payload){server.calls.push('track');if(!this.joined)return'error';this.tracked=payload;this._sync();return'ok'}
  presenceState(){const o={};for(const c of server.channels.get(this.topic)||[])if(c.tracked){const k=c.params.config.presence.key;(o[k]=o[k]||[]).push({presence_ref:'r'+k,...c.tracked})}return o}
  async send(args){server.calls.push('send:'+args.type+':'+args.event);if(!this.joined)throw new Error('the adapter sent while not joined (the real client would fall back to HTTP)');
    for(const c of server.channels.get(this.topic)||[]){if(c===this&&!this.params.config.broadcast.self)continue;
      for(const x of c.b)if(x.type==='broadcast'&&x.filter.event===args.event)setTimeout(()=>x.cb({type:'broadcast',event:args.event,payload:JSON.parse(JSON.stringify(args.payload))}),2)}
    return'ok'}
  _gone(){if(!this.joined)return;this.joined=false;this.tracked=null;const set=server.channels.get(this.topic);set.delete(this);for(const c of set){for(const x of c.b)if(x.type==='presence'&&x.filter.event==='sync')setTimeout(()=>x.cb(),1)}}
  async unsubscribe(){server.calls.push('unsubscribe');this._gone();return'ok'}
  teardown(){server.calls.push('teardown');this.b=[]}
}
class StubClient{
  constructor(endPoint,options){if(!options||!options.params||!options.params.apikey)throw new Error('API key is required to connect to Realtime');
    this.endPoint=endPoint;this.options=options;this.chans=[];this.failJoin=StubClient.failNext;StubClient.failNext=false;server.clients.push(this)}
  channel(topic,params={config:{}}){const c=new StubChannel(this,topic,params);this.chans.push(c);return c}
  async removeChannel(ch){server.calls.push('removeChannel');const r=await ch.unsubscribe();ch.teardown();return r}
  async disconnect(){server.calls.push('disconnect');for(const c of this.chans)c._gone();return'ok'}
  // what the network does to a client: the socket drops; the real client reports CHANNEL_ERROR to the subscribe callback
  _dropSocket(){for(const c of this.chans){c._gone();c.cb&&c.cb('CHANNEL_ERROR',new Error('socket closed'))}}
}
let failed=0;const out=(ok,name,d='')=>{if(!ok)failed++;console.log(`${ok?'PASS':'FAIL'} ${name}${d?'  '+d:''}`)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const mk=async()=>{const t=await supabaseTransport({url:'https://abcdefgh.supabase.co/',key:'sb_publishable_test'},{RealtimeClient:StubClient});
  const log={m:[],p:[],s:[]};t.onMessage(m=>log.m.push(m));t.onPresence(p=>log.p.push(p));t.onStatus((s,d)=>log.s.push(s+(d?':'+d:'')));return{t,log}};

const a=await mk(),b=await mk();
await a.t.join('KQXMB',{pid:'aaaaaaaaaaaaaaaa',t0:1,name:'Asha'});await b.t.join('KQXMB',{pid:'bbbbbbbbbbbbbbbb',t0:2,name:'Bo'});await sleep(20);
const c0=server.clients[0],ch0=c0.chans[0];
out(c0.endPoint==='https://abcdefgh.supabase.co/realtime/v1'&&c0.options.params.apikey==='sb_publishable_test'&&ch0.topic==='marbles:KQXMB'
  &&ch0.params.config.broadcast.self===false&&ch0.params.config.presence.key==='aaaaaaaaaaaaaaaa'&&a.log.s.join()==='connecting,open',
  'join','endpoint <url>/realtime/v1, apikey in params, channel marbles:KQXMB, self:false, presence key = pid, status connecting then open');
const last=a.log.p[a.log.p.length-1]||[];
out(last.length===2&&last.some(x=>x.pid==='bbbbbbbbbbbbbbbb'&&x.t0===2&&x.name==='Bo')&&server.calls.filter(x=>x==='track').length===2,
  'presence list',`both members seen as {pid,t0,name}; track called once per join`);
a.t.send({v:1,t:'bye',from:'aaaaaaaaaaaaaaaa',i:1});await sleep(20);
out(b.log.m.length===1&&b.log.m[0].t==='bye'&&a.log.m.length===0,'send and receive','one broadcast event "m"; the payload arrives whole; the sender does not get its own message');
c0._dropSocket();await sleep(20);
const closedOnce=a.log.s.filter(x=>x.startsWith('closed')).length===1,n=server.calls.length;a.t.send({v:1,t:'bye',from:'aaaaaaaaaaaaaaaa',i:2});await sleep(10);
out(closedOnce&&server.calls.includes('disconnect')&&server.calls.length===n&&(b.log.p[b.log.p.length-1]||[]).length===1,
  'socket drop','reported "closed" once, the client is disconnected for good (no rejoin by the library), nothing is sent while closed, the other side sees one member');
await a.t.join('KQXMB',{pid:'aaaaaaaaaaaaaaaa',t0:1,name:'Asha'});await sleep(20);
out(server.clients.length===3&&(b.log.p[b.log.p.length-1]||[]).length===2&&a.log.s[a.log.s.length-1]==='open','rejoin','a new client per join; both members listed again');
StubClient.failNext=true;const c=await mk();let rejected='';await c.t.join('KQXMB',{pid:'cccccccccccccccc',t0:3,name:''}).catch(e=>{rejected=e.message});
out(/CHANNEL_ERROR/.test(rejected)&&c.log.s.join().startsWith('connecting,closed'),'refused join',`the promise rejects (${rejected}) and the status is "closed"`);
b.t.leave();await sleep(20);
out(server.calls.includes('removeChannel')&&(a.log.p[a.log.p.length-1]||[]).length===1&&b.log.s.filter(x=>x.startsWith('closed')).length===0,'leave','removeChannel then disconnect; the other side sees one member');
// and the room on top of the adapter: two rooms start a game through the stub
{const A=await mk(),B=await mk(),ev=[];
 const ra=createRoom({transport:A.t,clock:realClock,storage:makeStorage(),cfg:{},newGame:toyNew,name:'A'}),rb=createRoom({transport:B.t,clock:realClock,storage:makeStorage(),cfg:{},newGame:toyNew,name:'B'});
 ra.on(e=>ev.push('a:'+e.type));rb.on(e=>ev.push('b:'+e.type));
 await ra.join('KQXMC');await sleep(30);await rb.join('KQXMC');
 const t0=Date.now();while(Date.now()-t0<8000&&!(ra.state.status==='playing'&&rb.state.status==='playing'))await sleep(50);
 out(ra.state.status==='playing'&&rb.state.status==='playing'&&ra.state.S.g===rb.state.S.g,'two rooms through the adapter',`game ${ra.state.S&&ra.state.S.g} started in ${Date.now()-t0} ms`);
 ra.leave();rb.leave()}
console.log('  (a stub written from the documentation: this says nothing about a real Supabase project)');
console.log(failed?`t_supabase_stub: ${failed} FAILED`:'t_supabase_stub: all passed');
process.exit(failed?1:0);
