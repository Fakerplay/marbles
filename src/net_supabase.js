// Marbles: the Supabase Realtime transport (Broadcast + Presence only; no tables, no auth, no server code).
// Loaded only through createTransport() in net.js, so the game's main bundle never contains the client library.
//
// Written from these pages, read on 4 Dec 2026 (nothing here is from memory):
//   https://supabase.com/docs/guides/realtime/broadcast   channel(name,{config}), .on('broadcast',{event},cb), .subscribe(cb), .send({type:'broadcast',event,payload});
//                                                         "By default, broadcast messages are only sent to other clients" (config.broadcast.self), config.broadcast.ack
//   https://supabase.com/docs/guides/realtime/presence    .on('presence',{event:'sync'},cb), channel.presenceState() -> {key:[payload,...]}, channel.track(payload), config.presence.key
//   https://supabase.com/docs/guides/realtime/limits      Free: 200 connections, 100 messages/s, 100 joins/s, 20 presence messages/s, 5 presence calls per client per 30 s, payload 256 KB
//   https://supabase.com/docs/guides/realtime/settings    "Allow public access to channels" is on by default and must stay on (this adapter joins a public channel)
//   https://supabase.com/docs/guides/realtime/protocol    wss://<ref>.supabase.co/realtime/v1/websocket?apikey=...; heartbeat at least every 25 s
//   https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages   a broadcast counts once for the send and once per client that receives it
//   @supabase/realtime-js 2.120.0, README.md and src/RealtimeClient.ts / RealtimeChannel.ts as published on npm:
//     standalone use `new RealtimeClient('https://<ref>.supabase.co/realtime/v1',{params:{apikey:'<publishable key>'}})`;
//     subscribe statuses SUBSCRIBED | TIMED_OUT | CLOSED | CHANNEL_ERROR; send() resolves 'ok' | 'timed out' | 'error';
//     the client reconnects and rejoins by itself (1, 2, 5, 10 s) and send() falls back to an HTTP request while the channel is not joined.
//
// One picture for the room (net.js owns the reconnect schedule): this adapter makes a new client for every join and, at the
// first sign of trouble (any subscribe status other than SUBSCRIBED, or a failed heartbeat), disconnects that client for
// good and reports 'closed'. The library's own reconnect therefore never runs, and nothing is sent unless the channel is
// joined, so the HTTP fallback is never used either. Presence is tracked once per join and never updated.
import {RealtimeClient} from '@supabase/realtime-js';

const EVENT='m';   // the one broadcast event name
export async function supabaseTransport({url,key},deps={}){
  const Client=deps.RealtimeClient||RealtimeClient;
  let onM=()=>{},onP=()=>{},onS=()=>{};
  let cur=null;    // {client,channel,open}
  function drop(c,detail){
    if(!c||c.gone)return;c.gone=true;const wasCur=cur===c;if(wasCur)cur=null;
    try{c.channel.teardown()}catch(e){}
    try{Promise.resolve(c.client.disconnect()).catch(()=>{})}catch(e){}
    if(wasCur&&detail!==null)onS('closed',detail);
  }
  function presence(c){
    if(cur!==c||!c.open)return;
    const st=c.channel.presenceState(),out=[];
    for(const k of Object.keys(st)){const a=st[k];if(!Array.isArray(a)||!a.length)continue;const p=a[a.length-1];
      if(p&&typeof p.pid==='string')out.push({pid:p.pid,t0:p.t0,name:p.name})}
    onP(out);
  }
  return{
    join(room,info){
      drop(cur,null);onS('connecting');
      return new Promise((res,rej)=>{
        let settled=false,c;
        const fail=detail=>{if(!c||c.gone)return;const first=!settled;settled=true;drop(c,detail);if(first)rej(new Error(detail))};
        let client;
        try{client=new Client(String(url).replace(/\/+$/,'')+'/realtime/v1',{params:{apikey:key},
          heartbeatCallback:s=>{if(s==='timeout'||s==='error')fail('heartbeat '+s)}})}
        catch(e){onS('closed',e.message);rej(e);return}
        const channel=client.channel('marbles:'+room,{config:{broadcast:{self:false,ack:false},presence:{key:info.pid}}});
        c=cur={client,channel,open:false,gone:false};
        channel.on('broadcast',{event:EVENT},msg=>{if(cur===c&&msg&&msg.payload)onM(msg.payload)});
        channel.on('presence',{event:'sync'},()=>presence(c));
        channel.subscribe(async(status,err)=>{
          if(c.gone)return;
          if(status!=='SUBSCRIBED'){fail(status+(err&&err.message?': '+err.message:''));return}
          if(c.open)return;
          c.open=true;
          let r;try{r=await channel.track({pid:info.pid,t0:info.t0,name:info.name})}catch(e){r='error'}
          if(c.gone)return;
          if(r!=='ok'){fail('presence track: '+r);return}
          settled=true;onS('open');res();presence(c);
        });
      });
    },
    send(msg){const c=cur;if(!c||!c.open)return;
      try{Promise.resolve(c.channel.send({type:'broadcast',event:EVENT,payload:msg})).catch(()=>{})}catch(e){}},
    leave(){const c=cur;if(!c)return;cur=null;c.gone=true;
      try{Promise.resolve(c.client.removeChannel(c.channel)).catch(()=>{}).then(()=>{try{c.client.disconnect()}catch(e){}})}catch(e){}},
    onMessage(f){onM=f},onPresence(f){onP=f},onStatus(f){onS=f},
  };
}
