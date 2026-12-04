// Marbles: the test relay. A test tool only; it is never part of the release.
//   node tools/net/relay.mjs --port 8805 [--latency MS] [--loss P]
// WebSocket rooms by path (ws://host:port/CODE). The first message of a client is {sys:'join',pid,t0,name}; every other
// message is forwarded to the other members of the room. Joins and leaves (socket closed, or 10 s of silence) are announced
// to the whole room as {sys:'presence',members:[{pid,t0,name}]}. {sys:'hb'} only proves the client is alive.
// On exit (SIGINT/SIGTERM) it prints one line per room: messages, peak messages in any 1 s, largest message.
// Written with Node's own modules (http, crypto): nothing to install.
import http from 'node:http';
import crypto from 'node:crypto';

const arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>0?Number(process.argv[i+1]):d};
const PORT=arg('port',8805),LAT=arg('latency',0),LOSS=arg('loss',0),SILENCE=10000;
const rooms=new Map();   // code -> {members:Set, n, peak, big, times:[]}

function frame(text){
  const b=Buffer.from(text),n=b.length;
  const h=n<126?Buffer.from([0x81,n]):n<65536?Buffer.from([0x81,126,n>>8,n&255]):Buffer.concat([Buffer.from([0x81,127]),(()=>{const x=Buffer.alloc(8);x.writeBigUInt64BE(BigInt(n));return x})()]);
  return Buffer.concat([h,b]);
}
const send=(c,text)=>{if(!c.sock.destroyed)c.sock.write(frame(text))};
const announce=r=>{const members=[...r.members].filter(c=>c.info).map(c=>c.info),t=JSON.stringify({sys:'presence',members});for(const c of r.members)send(c,t)};
function leave(c){if(c.gone)return;c.gone=true;c.room.members.delete(c);try{c.sock.destroy()}catch(e){}announce(c.room)}
function count(r,text){
  const t=Date.now();r.n++;if(text.length>r.big)r.big=text.length;
  r.times.push(t);while(r.times.length&&t-r.times[0]>=1000)r.times.shift();if(r.times.length>r.peak)r.peak=r.times.length;
}
function onText(c,text){
  c.last=Date.now();
  let m;try{m=JSON.parse(text)}catch(e){return}
  if(m&&m.sys==='hb')return;
  if(m&&m.sys==='join'){c.info={pid:String(m.pid),t0:Number(m.t0),name:String(m.name||'')};announce(c.room);return}
  if(!c.info)return;
  count(c.room,text);
  for(const o of c.room.members){if(o===c||!o.info)continue;if(LOSS>0&&Math.random()<LOSS)continue;
    if(LAT>0)setTimeout(()=>send(o,text),LAT*(.5+Math.random()));else send(o,text)}
}
const server=http.createServer((q,s)=>{s.writeHead(200,{'content-type':'text/plain'});s.end('marbles test relay\n')});
server.on('upgrade',(req,sock)=>{
  const key=req.headers['sec-websocket-key'],code=decodeURIComponent((req.url||'/').split('?')[0].slice(1))||'_';
  if(!key){sock.destroy();return}
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '
    +crypto.createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n');
  sock.setNoDelay(true);
  if(!rooms.has(code))rooms.set(code,{members:new Set(),n:0,peak:0,big:0,times:[]});
  const c={sock,room:rooms.get(code),info:null,last:Date.now(),gone:false};c.room.members.add(c);
  let buf=Buffer.alloc(0),parts=[];
  sock.on('data',d=>{
    buf=Buffer.concat([buf,d]);
    for(;;){
      if(buf.length<2)return;
      const fin=buf[0]&0x80,op=buf[0]&15,masked=buf[1]&0x80;let len=buf[1]&127,off=2;
      if(len===126){if(buf.length<4)return;len=buf.readUInt16BE(2);off=4}
      else if(len===127){if(buf.length<10)return;len=Number(buf.readBigUInt64BE(2));off=10}
      if(len>1<<20){leave(c);return}
      const need=off+(masked?4:0)+len;if(buf.length<need)return;
      let data=buf.subarray(off+(masked?4:0),need);
      if(masked){const k=buf.subarray(off,off+4);data=Buffer.from(data);for(let i=0;i<data.length;i++)data[i]^=k[i&3]}
      buf=buf.subarray(need);
      if(op===8){leave(c);return}
      if(op===9){sock.write(Buffer.concat([Buffer.from([0x8a,data.length]),data]));continue}
      if(op===10)continue;
      parts.push(data);if(fin){const text=Buffer.concat(parts).toString('utf8');parts=[];onText(c,text)}
    }
  });
  sock.on('close',()=>leave(c));sock.on('error',()=>leave(c));
});
setInterval(()=>{const t=Date.now();for(const r of rooms.values())for(const c of[...r.members])if(t-c.last>SILENCE)leave(c)},1000).unref();
function report(){
  for(const[code,r]of rooms)console.log(`room ${code}: messages ${r.n}, peak ${r.peak} msg/s, largest ${r.big} B`);
  process.exit(0);
}
process.on('SIGINT',report);process.on('SIGTERM',report);
server.listen(PORT,'127.0.0.1',()=>console.log(`relay listening on ws://127.0.0.1:${PORT}${LAT?` latency ${LAT} ms`:''}${LOSS?` loss ${LOSS}`:''}`));
