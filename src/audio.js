// Marbles: sound. Everything is synthesised with Web Audio (no audio files), so it works inside the sandboxed page.
// The context can only start from a user gesture: call unlock() from pointer/key handlers. Every call here is safe before that.
let ctx=null,master=null,noise=null,rollG=null,rollF=null,gritG=null,ambG=null,muted=false,lastClick=0,nextBird=0,rollNow=0,want=true;
const AC=typeof window!=='undefined'&&(window.AudioContext||window.webkitAudioContext);

function build(){
  master=ctx.createGain();master.gain.value=muted?0:1;
  const comp=ctx.createDynamicsCompressor();comp.threshold.value=-14;comp.ratio.value=5;comp.attack.value=.003;comp.release.value=.12;
  master.connect(comp).connect(ctx.destination);
  // two seconds of noise, reused by every noisy sound
  const n=ctx.sampleRate*2|0;noise=ctx.createBuffer(1,n,ctx.sampleRate);const d=noise.getChannelData(0);let b=0;
  for(let i=0;i<n;i++){const w=Math.random()*2-1;b=.97*b+.03*w;d[i]=w*.55+b*6}
  // rolling: glass on packed dirt = a low rumble plus a little grit, both silent until something rolls
  const loop=()=>{const s=ctx.createBufferSource();s.buffer=noise;s.loop=true;s.start(0,Math.random()*1.5);return s};
  rollF=ctx.createBiquadFilter();rollF.type='bandpass';rollF.frequency.value=320;rollF.Q.value=.9;rollG=ctx.createGain();rollG.gain.value=0;
  loop().connect(rollF).connect(rollG).connect(master);
  const hp=ctx.createBiquadFilter();hp.type='highpass';hp.frequency.value=2600;gritG=ctx.createGain();gritG.gain.value=0;
  loop().connect(hp).connect(gritG).connect(master);
  // outdoor air: slow, quiet wind
  const lp=ctx.createBiquadFilter();lp.type='lowpass';lp.frequency.value=420;lp.Q.value=.3;ambG=ctx.createGain();ambG.gain.value=.0;
  loop().connect(lp).connect(ambG).connect(master);
  const lfo=ctx.createOscillator(),lg=ctx.createGain();lfo.frequency.value=.07;lg.gain.value=.012;lfo.connect(lg).connect(ambG.gain);lfo.start();
  ambG.gain.setTargetAtTime(.03,ctx.currentTime,1.5);
  nextBird=ctx.currentTime+2.5;
}
// Start (or restart) audio. Must be called from inside a user gesture at least once; calling it again is cheap.
export function unlock(){
  if(!AC)return;
  if(!ctx){try{ctx=new AC();build()}catch(_){ctx=null;return}}
  if(want&&ctx.state!=='running'){try{const p=ctx.resume();if(p&&p.catch)p.catch(()=>{})}catch(_){}}
}
// Tab hidden / shown. iOS also parks the context in an "interrupted" state on calls and app switches; the next gesture calls unlock() again.
export function setActive(on){want=on;if(!ctx)return;try{const p=on?ctx.resume():ctx.suspend();if(p&&p.catch)p.catch(()=>{})}catch(_){}}
export function setMuted(m){muted=!!m;if(master)master.gain.setTargetAtTime(muted?0:1,ctx.currentTime,.03)}
export const isMuted=()=>muted;
export const running=()=>!!ctx&&ctx.state==='running';
const ok=()=>ctx&&ctx.state==='running'&&!muted;

function tone(f,vol,dur,type='sine',t0=0,f2=0){const t=ctx.currentTime+t0,o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.setValueAtTime(f,t);if(f2)o.frequency.exponentialRampToValueAtTime(f2,t+dur);
  g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);o.connect(g).connect(master);o.start(t);o.stop(t+dur+.02)}
function burst(type,f,q,vol,dur,t0=0){const t=ctx.currentTime+t0,s=ctx.createBufferSource(),fl=ctx.createBiquadFilter(),g=ctx.createGain();s.buffer=noise;fl.type=type;fl.frequency.value=f;fl.Q.value=q;
  g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);s.connect(fl).connect(g).connect(master);s.start(t,Math.random()*1.8,dur+.02)}

// glass on glass. v = closing speed (mm/s); big = the heavier shooter is involved (a little lower and longer);
// slide = how fast the two surfaces rubbed past each other (mm/s): a glancing hit is thinner, with a short glassy scrape
const V_CLICK=2300;   // closing speed that sounds as loud as it gets (the hardest hits of a full-power shot)
export function click(v,big,slide=0){
  if(!ok())return;const now=ctx.currentTime;if(now-lastClick<.012)return;lastClick=now;
  const k=Math.min(1,v/V_CLICK),vol=.5*Math.pow(k,.7);if(vol<.012)return;
  const cut=Math.min(1,slide/(v+200)/2.5),f=(big?2700:3300)+Math.random()*900+k*500+cut*350,dur=.035+.07*k;
  tone(f,vol*.55*(1-.3*cut),dur,'sine');tone(f*1.47,vol*.3,dur*.7,'sine');if(k>.25)tone(f*2.31,vol*.16,dur*.45,'sine');
  burst('highpass',4200,.5,vol*.5,.012);if(cut>.3)burst('bandpass',5200,2.5,vol*.22*cut,.03);
}
// marble landing. v = downward speed, slip = how fast its underside skids over the ground at that moment (both mm/s), grass = it came down on grass
export function thud(v,slip=0,grass=false){
  if(!ok())return;const vol=Math.min(.42,v/2600)*(grass?.55:1);if(vol<.02)return;
  tone(grass?120:150,vol,.11,'sine',0,55);burst('lowpass',700+vol*900,.6,vol*.5,.07);
  const sc=Math.min(1,slip/2600);if(sc>.15)burst('bandpass',grass?3200:1900,.7,vol*.3*sc,.05+.05*sc);   // the skid: a short scrape of grit
}
// a marble running into the edge of the meadow: a soft knock and a rustle
export function bump(v){
  if(!ok())return;const vol=Math.min(.22,v/4000);if(vol<.015)return;
  tone(110,vol,.09,'sine',0,60);burst('bandpass',2600,.6,vol*.5,.09);
}
// the finger snapping forward
export function flick(p){if(!ok())return;burst('bandpass',1700+p*900,1.2,.16+.2*p,.035);tone(210,.1+.12*p,.07,'sine',0,90)}
// a detent felt while pulling back (p = power 0..1)
export function detent(p){if(!ok())return;tone(520+p*520,.035+.02*p,.03,'triangle')}
// a marble crossing the chalk line
export function chalk(){if(!ok())return;burst('bandpass',2400,.8,.07,.12);tone(1320,.03,.12,'sine')}
// a captured marble dropping into the tray: a rising glass chime (i = 0,1,2…)
const PENTA=[0,2,4,7,9,12,14,16,19,21,24,26,28];
export function collect(i){if(!ok())return;const f=784*Math.pow(2,PENTA[Math.min(i,PENTA.length-1)]/12);tone(f,.11,.5,'sine');tone(f*2.76,.035,.22,'sine');burst('highpass',5000,.5,.04,.01)}
export function win(){if(!ok())return;[0,4,7,12,16].forEach((s,i)=>{const f=523.25*Math.pow(2,s/12);tone(f,.1,.7,'sine',i*.11);tone(f*2.76,.03,.3,'sine',i*.11)})}
export function miss(){if(!ok())return;tone(233,.06,.16,'sine',0,196);tone(175,.05,.22,'sine',.12,147)}
export function stuck(){if(!ok())return;tone(196,.07,.2,'triangle',0,147)}
export function turn(){if(!ok())return;tone(660,.045,.12,'sine');tone(880,.045,.16,'sine',.09)}
export function ui(){if(!ok())return;tone(1150,.04,.035,'triangle')}

// Call once per frame with what the physics reports for the marbles that are on the ground (marbles in the air are silent):
// speed = their summed ground speed (mm/s), grass = share of that speed that is on grass (0..1),
// skid = summed slip speed of the undersides of those on dirt (mm/s; 0 when everything is rolling cleanly), slow = playback rate (1 = normal, less in slow motion).
export function frame(speed,grass,skid=0,slow=1){
  if(!ctx||ctx.state!=='running')return;const t=ctx.currentTime,k=Math.min(1,speed/3000),s=Math.min(1,skid/2600),q=.55+.45*slow;
  if(k>0||s>0||rollNow>0){rollNow=k+s;
    rollG.gain.setTargetAtTime(Math.pow(k,.8)*.34*(1-.55*grass)*q,t,.05);rollF.frequency.setTargetAtTime((210+640*k)*q,t,.06);
    gritG.gain.setTargetAtTime((Math.pow(k,.9)*(.035+.11*grass)+Math.pow(s,.8)*.07)*q,t,.05)}
  if(t>nextBird){nextBird=t+5+Math.random()*9;if(!muted){ // a bird somewhere in the trees
    const n=2+Math.random()*4|0,f0=2600+Math.random()*1900,v=.008+Math.random()*.014;let at=0;
    for(let i=0;i<n;i++){const d=.05+Math.random()*.07;tone(f0*(1+Math.random()*.25),v,d,'sine',at,f0*(.72+Math.random()*.2));at+=d+.03+Math.random()*.07}}}
}
