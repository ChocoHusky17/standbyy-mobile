'use strict';
(function(){
const SB='https://tuherrvhmvajrtwavqmv.supabase.co';
const API=SB+'/functions/v1/inbox-api';
const KEY='standbyy.session';
const root=document.getElementById('app');
const S={section:'inbox',ph:null,filters:new Set(),ordStat:null,ord:null,team:null,teamUnread:0,teamTick:0,session:null,revision:0,state:null,filter:'all',search:'',open:null,chat:null,pollTimer:null,sending:false};

// ---- small helpers
function h(tag,props,...kids){
  const e=document.createElement(tag);
  for(const k in (props||{})){
    const v=props[k];
    if(k==='class')e.className=v;
    else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);
    else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v);
  }
  for(const c of kids.flat())if(c!=null&&c!==false)e.append(c.nodeType?c:document.createTextNode(String(c)));
  return e;
}
function store(get,val){try{if(get)return localStorage.getItem(KEY);if(val==null)localStorage.removeItem(KEY);else localStorage.setItem(KEY,val)}catch(e){return null}}
function toast(t){const e=h('div',{class:'toast'},t);document.body.append(e);setTimeout(()=>e.remove(),2500)}
function uuid(){return crypto.randomUUID?crypto.randomUUID():'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)})}
function ts(v){if(v==null)return null;if(typeof v==='number')return v>1e12?v:v*1000;const d=Date.parse(v);return isNaN(d)?null:d}
const tz='Asia/Bangkok';
const fmtCache=new Map();
function fmt(loc,o){const k=loc+JSON.stringify(o);let f=fmtCache.get(k);if(!f)fmtCache.set(k,f=new Intl.DateTimeFormat(loc,Object.assign({timeZone:tz},o)));return f}
const DAY={year:'numeric',month:'2-digit',day:'2-digit'};
function dayKey(ms){return fmt('en-CA',DAY).format(ms)}
// Like LINE: วันนี้, เมื่อวาน, or 17 พ.ย. (อ.) (with the year when not this year).
function dayLabel(ms){const k=dayKey(ms);if(k===dayKey(Date.now()))return 'วันนี้';if(k===dayKey(Date.now()-864e5))return 'เมื่อวาน';
  const o={calendar:'gregory'};
  const dm=fmt('th-TH',{...o,day:'numeric',month:'short'}).format(ms),wd={Sun:'อา.',Mon:'จ.',Tue:'อ.',Wed:'พ.',Thu:'พฤ.',Fri:'ศ.',Sat:'ส.'}[fmt('en-US',{weekday:'short'}).format(ms)]||'';
  const y=fmt('en-CA',{year:'numeric'}).format(ms),thisYear=fmt('en-CA',{year:'numeric'}).format(Date.now());
  return dm+(y!==thisYear?' '+y:'')+' ('+wd+')'}
function hm(ms){return fmt('th-TH',{hour:'2-digit',minute:'2-digit',hour12:false}).format(ms)}
function listTime(ms){if(ms==null)return '';return dayKey(ms)===dayKey(Date.now())?hm(ms):fmt('th-TH',{day:'numeric',month:'short'}).format(ms)}

// ---- session / network
function loadSession(){try{const s=JSON.parse(store(true)||'null');return s&&s.token&&s.publicKey?s:null}catch(e){return null}}
function saveSession(s){S.session=s;store(false,s?JSON.stringify(s):null)}
const TH_ERR={'Start your shift first':'ต้องเข้าเวรก่อน','Hand off waiting conversations before ending shift':'ส่งต่อแชทที่รอตอบก่อนออกเวร',
 'Choose an active on-duty admin or return to queue':'เลือกแอดมินที่เข้าเวรอยู่ หรือคืนเข้าคิวกลาง','Only assigned admin or owner can hand off this chat':'เฉพาะเจ้าของแชทหรือ owner เท่านั้นที่ส่งต่อได้',
 'Conversation unavailable or already assigned':'แชทนี้มีผู้ดูแลแล้ว','Action status changed; reload before saving':'สถานะเปลี่ยนจากเครื่องอื่น ลองอีกครั้ง'};
class ApiError extends Error{constructor(status,message){super(TH_ERR[message]||message);this.status=status}}
// A request that hangs (common on iPhone when the app comes back from the background) must not
// block everything after it, so every call gives up after a while: 20 s, plus time for big uploads.
function timedFetch(url,opts,ms){
  const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),ms);
  return fetch(url,Object.assign({},opts,{signal:ctl.signal}))
    .then(r=>r.text().then(text=>({ok:r.ok,status:r.status,text})))
    .catch(e=>{const slow=ctl.signal.aborted;throw Object.assign(new ApiError(0,slow?'เซิร์ฟเวอร์ตอบช้าเกินไป กำลังลองใหม่':'ติดต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสอบอินเทอร์เน็ต'),{slow})})
    .finally(()=>clearTimeout(t));
}
async function post(url,body,headers,ms){
  const json=JSON.stringify(body);
  const r=await timedFetch(url,{method:'POST',headers:Object.assign({'Content-Type':'application/json'},headers||{}),body:json,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'},ms||20000+Math.floor(json.length/10));
  let data=null;try{data=JSON.parse(r.text)}catch(e){}
  if(!r.ok)throw new ApiError(r.status,(data&&(data.message||data.error))||('ผิดพลาด ('+r.status+')'));
  return data;
}
let refreshing=null;
async function ensureFresh(){
  const s=S.session;if(!s||!s.refreshToken||!s.tokenExpiresAt)return;
  if(s.tokenExpiresAt>Date.now()/1000+60)return;
  if(!refreshing)refreshing=post(API+'/v1/refresh',{refreshToken:s.refreshToken}).then(n=>{saveSession(Object.assign({},s,n))}).catch(e=>{if(e.status===401||e.status===400||e.status===403)throw new ApiError(401,'การเข้าสู่ระบบหมดอายุ');throw e}).finally(()=>{refreshing=null});
  await refreshing;
}
// A sign-in that has ended (8 hours, or signed out elsewhere) must send the phone back to the
// sign-in page. That covers a refused token refresh too, and the database's "session expired" (403).
const signInEnded=e=>e&&(e.status===401||(e.status===403&&/session expired/i.test(e.message||'')));
async function authed(fn){
  try{await ensureFresh();return await fn()}
  catch(e){if(signInEnded(e)&&S.session){logout(true);throw new ApiError(401,e.message)}throw e}
}
function rpc(name,body){return authed(()=>post(SB+'/rest/v1/rpc/'+name,body,{apikey:S.session.publicKey,Authorization:'Bearer '+S.session.token}))}
function api(path,body,ms){return authed(()=>post(API+path,body,{Authorization:'Bearer '+S.session.token},ms))}
// An AI answer takes longer than other requests: each limit is above the server's own (draft 42 s, order and scan 45 s).
const AI_MS={draft:50000,order:58000,scan:58000};
const apiAI=(path,body,ms)=>api(path,body,ms).catch(e=>{throw e.slow?new ApiError(0,'AI ใช้เวลานานเกินไป ลองอีกครั้ง'):e});
function logout(expired){
  // Stop this phone's notifications first (needs the session), but never hold the user up for long.
  if(!expired&&S.session){Promise.race([pushOff(),new Promise(r=>setTimeout(r,4000))]).catch(()=>{}).finally(()=>logoutNow(false));return}
  logoutNow(expired);
}
function logoutNow(expired){
  if(!expired){pics.clear();forgetPics()}
  try{Object.keys(localStorage).filter(k=>k.startsWith('standbyy.cdraft.')||k.startsWith('standbyy.draft.')).forEach(k=>localStorage.removeItem(k))}catch(e){}
  nav.reset();
  clearInterval(S.pollTimer);S.pollTimer=null;saveSession(null);S.state=null;S.buckets={};S.pending=null;S.revision=0;S.open=null;S.chat=null;
  renderLogin(expired?'การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่':'');
}

let S_failCount=0;

// Line icons (one style, brand colour via currentColor) instead of emoji, which look different on every phone.
const ICONS={
 file:'<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/><path d="M9 13h6M9 17h4"/>',
 chat:'<path d="M4 5h16v11H9l-5 4z"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-6 8-6s6.5 2 8 6"/>',
 box:'<path d="M3 7.5l9-4.5 9 4.5-9 4.5z"/><path d="M3 7.5V17l9 4.5 9-4.5V7.5"/><path d="M12 12v9.5"/>',
 users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.6-5 6.5-5s5.5 1.5 6.5 5"/><circle cx="17" cy="9" r="2.5"/><path d="M17.2 14.6c2.1.4 3.6 1.9 4.3 4.4"/>',
 more:'<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
 tag:'<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.4"/>',image:'<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="9" cy="10" r="2"/><path d="M21 16.5l-5-4.5-9.5 8"/>',
 chart:'<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
 gear:'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',send:'<path d="M4.5 12L20 4.5 14 20l-2.8-6.2z"/><path d="M11.2 13.8L20 4.5"/>',
 camera:'<path d="M4 8h3.2l1.8-2.8h6l1.8 2.8H20v11H4z"/><circle cx="12" cy="13" r="3.5"/>',bolt:'<path d="M13 2.5L5 14h6l-1 7.5 8-11.5h-6z"/>',
 wand:'<path d="M4 20L15 9"/><path d="M14 4v3M12.5 5.5h3M19 8v2M18 9h2M18 14v3M16.5 15.5h3"/><path d="M13 7l4 4"/>',
 sparkle:'<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 16l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
 close:'<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
 bell:'<path d="M6 16v-5a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20.5a2 2 0 004 0"/>',logout:'<path d="M15 4h4v16h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>'};
function icon(name,cls){const sp=document.createElement('span');sp.className='ic'+(cls?' '+cls:'');sp.setAttribute('aria-hidden','true');
  sp.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+(ICONS[name]||'')+'</svg>';return sp}
/* Closing, one rule everywhere:
   - menus and information sheets: a title row with a round ✕ at the top right (44 px to tap), or tap outside;
   - confirmations and forms that send or save something: ยกเลิก + the action at the bottom (no ✕, tapping outside does nothing);
   - full-screen layers (create order, pick pictures, a file, a picture): the same round ✕ at the top right;
   - pages: ‹ at the top left. */
function closeBtn(onClose,dark){return h('button',{type:'button',class:'xbtn'+(dark?' dark':''),'aria-label':'ปิด',onclick:ev=>{ev.stopPropagation();onClose()}},h('span',{class:'xc'},icon('close')))}
function sheetHead(title,onClose){return h('div',{class:'sheethead'},h('h2',null,title),closeBtn(onClose))}
function logoImg(){return h('img',{class:'brand',src:'logo-mark.png',alt:'Standby.y',width:32,height:32})}
// ---- history: the phone's back button / edge swipe closes the top layer or screen
const nav={stack:[],ignore:0,lock:false,pending:[],
  push(close,el){
    if(nav.lock){nav.pending.push([close,el]);return}
    try{history.pushState({n:1},'')}catch(e){}
    nav.stack.push({close,el});
  },
  travel(n){nav.ignore++;nav.lock=true;history.go(n)},
  back(fallback){if(nav.stack.length)history.back();else if(fallback)fallback()},
  reset(){const n=nav.stack.length;nav.stack=[];if(n)nav.travel(-n)},
  drop(el){
    const i=nav.stack.findIndex(e=>e.el===el);if(i<0)return;
    if(i===nav.stack.length-1){nav.stack.pop();nav.travel(-1)}else nav.stack.splice(i,1);
  }};
try{history.replaceState({root:1},'')}catch(e){}
window.addEventListener('popstate',()=>{
  if(nav.ignore>0){nav.ignore--;if(nav.ignore===0){nav.lock=false;const q=nav.pending;nav.pending=[];q.forEach(([c,e])=>nav.push(c,e))}return}
  const e=nav.stack.pop();if(e)e.close();
});
new MutationObserver(ms=>ms.forEach(m=>{
  m.addedNodes.forEach(n=>{if(n.classList&&n.classList.contains('overlay')&&!n.__nav){n.__nav=1;nav.push(()=>n.remove(),n)}});
  m.removedNodes.forEach(n=>{if(n.__nav)nav.drop(n)});
})).observe(document.body,{childList:true});

// ---- running version, update banner, offline banner, pull to refresh
const RUNNING=((([...document.scripts].find(x=>/app\.js/.test(x.src))||{}).src||'').match(/[?&]v=(\d+)/)||[])[1]||'0';
function banner(id,cls,text,onclick){
  let b=document.getElementById(id);
  if(!text){if(b)b.remove();return}
  if(!b){b=h('button',{type:'button',id,class:'sysbanner '+cls});document.body.append(b)}
  b.textContent=text;b.onclick=onclick||null;
}
async function checkUpdate(){
  try{
    const r=await fetch('index.html?c='+Date.now(),{cache:'no-store',credentials:'omit'});if(!r.ok)return;
    const v=((await r.text()).match(/app\.js\?v=(\d+)/)||[])[1];
    if(v&&Number(v)>Number(RUNNING))banner('updbar','upd','มีเวอร์ชันใหม่ · แตะเพื่ออัปเดต',()=>{location.replace(location.pathname+'?u='+Date.now())});
  }catch(e){}
}
setInterval(()=>{if(!document.hidden)checkUpdate()},5*60*1000);
function netState(ok){
  if(ok)S_failCount=0;else S_failCount++;
  const off=(typeof navigator.onLine==='boolean'&&!navigator.onLine)||S_failCount>=2;
  banner('netbar','net',off?'เชื่อมต่อไม่ได้ · แตะเพื่อลองใหม่':'',()=>{poll(true)});
}
window.addEventListener('online',()=>poll(true));window.addEventListener('offline',()=>netState(false));
function pullRefresh(el,fn){
  let y0=null,dy=0;
  el.addEventListener('touchstart',e=>{y0=el.scrollTop<=0?e.touches[0].clientY:null;dy=0},{passive:true});
  el.addEventListener('touchmove',e=>{if(y0==null)return;dy=e.touches[0].clientY-y0;el.classList.toggle('pulling',dy>70)},{passive:true});
  el.addEventListener('touchend',()=>{el.classList.remove('pulling');if(y0!=null&&dy>70){toast('กำลังรีเฟรช…');fn()}y0=null;dy=0});
}

// ---- iPhone keyboard: iOS slides the whole page up to show the box being typed in and may leave it there after the
// keyboard closes (an empty screen). While typing in a page, the app takes the space above the keyboard; otherwise
// the page is always put back at the top. Pop-up sheets keep iOS's own behaviour while typed in.
try{history.scrollRestoration='manual'}catch(e){}
// iOS opens the Home Screen app with a page shorter than the screen by the top inset (WebKit bug 313800). style.css makes
// the document 100vh tall, which gets iOS to give the full height a moment later. Until then (or if it never does) the
// strip under the page already clears the home bar, so the page must not add its own gap for it. innerHeight, not
// clientHeight: clientHeight keeps the short value after the page has grown.
function shortView(doc){
  if(!standalone()||window.innerWidth>window.innerHeight)return false;
  const env=n=>{const p=h('div',{style:'position:fixed;visibility:hidden;height:env(safe-area-inset-'+n+',0px)'});document.body.append(p);const v=p.offsetHeight;p.remove();return v};
  const gap=screen.height-window.innerHeight;
  return gap>4&&env('top')>0&&gap>=env('bottom');
}
function fitView(){
  const vv=window.visualViewport,doc=document.documentElement;if(!vv||vv.scale>1.01)return;
  const a=document.activeElement,field=a&&/^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName),inApp=field&&root.contains(a);
  if(field&&!inApp)return;
  const kb=inApp&&doc.clientHeight-vv.height>120,ch=S.chat,want=kb?Math.round(vv.height)+'px':'';
  if(root.style.height!==want){
    const stick=ch&&ch.els&&ch.stick;if(ch)ch.fitting=true;
    doc.classList.toggle('kb',!!kb);root.style.height=want;
    if(stick)ch.els.msgs.scrollTop=ch.els.msgs.scrollHeight;
    if(kb&&!(ch&&ch.els))a.scrollIntoView({block:'nearest'});
    if(ch)requestAnimationFrame(()=>{ch.fitting=false});
  }
  if(!kb)doc.classList.toggle('short',shortView(doc));
  if((window.scrollY||vv.offsetTop>0)&&doc.scrollHeight<=(standalone()?Math.max(doc.clientHeight,screen.height):doc.clientHeight)+1)window.scrollTo(0,0);
}
const fitSoon=()=>{requestAnimationFrame(fitView);setTimeout(fitView,120);setTimeout(fitView,400)};
if(window.visualViewport){visualViewport.addEventListener('resize',fitView);visualViewport.addEventListener('scroll',fitView)}
['resize','focusin','focusout','pageshow','orientationchange','popstate'].forEach(n=>window.addEventListener(n,fitSoon));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)fitSoon()});

// ---- login
function renderLogin(msg){
  const id=h('input',{type:'text',placeholder:'ชื่อผู้ใช้',autocomplete:'username',autocapitalize:'none',autocorrect:'off',spellcheck:'false'});
  const pw=h('input',{type:'password',placeholder:'รหัสผ่าน',autocomplete:'current-password'});
  const err=h('div',{class:'note err',style:msg?'':'display:none'},msg||'');
  const btn=h('button',{type:'submit'},'เข้าสู่ระบบ');
  const form=h('form',{class:'login',onsubmit:async ev=>{
    ev.preventDefault();if(!id.value.trim()||!pw.value)return;
    btn.disabled=true;err.style.display='none';
    try{
      const r=await post(API+'/v1/login',{id:id.value.trim(),password:pw.value});
      pw.value='';
      saveSession(r);startApp();
    }catch(e){
      err.textContent=e.status===401?'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง':e.status===429?'ลองผิดหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่':e.message;
      err.style.display='';btn.disabled=false;
    }
  }},h('div',{class:'loginhead'},h('img',{class:'loginlogo',src:'logo-mark.png',alt:''}),h('div',{class:'logintext'},h('h1',null,'Standby.y'),h('p',null,'ตอบลูกค้าและดูแลออเดอร์ของร้าน'))),id,pw,err,btn);
  root.replaceChildren(form);
}

// ---- state polling
function conv(id){return S.state&&S.state.conversations.find(c=>c.id===id)}
function adminName(id){const a=S.state&&S.state.admins&&S.state.admins.find(x=>x.id===id);return a?a.name:id}
let polling=null,pollNext=null;
// One poll at a time. A forced one asked for while another runs waits for it and then runs, and its caller waits
// for that fresh answer (a send that retries needs the chat's new version, not the old one).
function poll(force){
  if(polling){
    if(!force)return polling;
    if(!pollNext)pollNext=polling.then(()=>{pollNext=null;return S.session?poll(true):undefined});
    return pollNext;
  }
  polling=pollOnce(force).finally(()=>{polling=null});
  return polling;
}
// The list comes in 32 groups of chats (migration 126): only groups that changed are sent again.
async function pollState(force){
  const p_revision=force?'':String(S.revision||'');
  if(S.noDelta)return rpc('inbox_poll_summary',{p_revision});
  const known={};if(S.state)for(const b in S.buckets||{})known[b]=S.buckets[b].h;
  let r;
  try{r=await rpc('inbox_poll_delta',{p_revision,p_buckets:known})}
  catch(e){if(e.status!==404)throw e;S.noDelta=true;return rpc('inbox_poll_summary',{p_revision})}
  if(r.state){
    const next={};
    for(const b in r.buckets||{}){const g=r.buckets[b];next[b]=g.list?g:S.buckets[b]}
    S.buckets=next;r.state.conversations=Object.values(next).flatMap(g=>g.list);
  }
  return r;
}
async function pollOnce(force){
  try{
    const session=S.session,r=await pollState(force);
    if(S.session!==session&&(!S.session||!session||S.session.id!==session.id))return;
    if(r.state){S.state=r.state;S.revision=r.revision}
    if(S.state&&r.waits)for(const c of S.state.conversations)if(r.waits[c.id]!=null)c.waiting_seconds=r.waits[c.id];
    loadOrderStatuses();
    if(S.team)updateTeam();else if(S.ord||S.ph){}else if(S.open)updateChat();else{renderList();if(S.teamTick++%3===0)teamPeek()}
    updateTitle();netState(true);notifJump();
  }catch(e){if(e.status!==401){showNetErr(e);netState(false)}}
}
// Tapping a push notification: if exactly one chat has something new for me (mine or free), open it.
function notifJump(){
  if(!S.notifJump||!S.state)return;
  if(Date.now()-S.notifJump>20000){S.notifJump=0;return}
  const want=S.notifChat;
  if(want){
    if(conv(want)){S.notifJump=0;S.notifChat='';if(S.open!==want){S.team=null;S.ord=null;S.ph=null;openChat(want)}}
    return;
  }
  S.notifJump=0;
  const me=S.session.id;
  const c=S.state.conversations.filter(x=>(x.unread_count||0)>0&&(!x.owner||x.owner===me));
  if(c.length===1&&S.open!==c[0].id){S.team=null;S.ord=null;S.ph=null;openChat(c[0].id)}
}
try{
  if(location.search.includes('n=1')){S.notifJump=Date.now();const m=location.search.match(/[?&]chat=([^&]+)/);if(m)S.notifChat=decodeURIComponent(m[1])}
  if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{if(e.data&&e.data.type==='notif'){S.notifJump=Date.now();S.notifChat=e.data.chat||'';if(S.session)poll(true)}});
}catch(e){}
function showNetErr(e){const n=document.getElementById('neterr');if(n)n.textContent=e.message}
function totalUnread(){return S.state?S.state.conversations.reduce((n,c)=>n+(c.unread_count||0),0):0}
function updateTitle(){const n=totalUnread();document.title=n?'('+n+') Standby.y':'Standby.y'}
// LINE's monthly message allowance: when it is used up the app says so before anyone tries to send.
const QUOTA_MSG='โควต้าข้อความ LINE เดือนนี้เต็มแล้ว ส่งจากแอปไม่ได้จนถึงเดือนหน้า — ตอบลูกค้าใน LINE OA';
async function checkQuota(){
  try{const q=await apiGet('/v1/line/quota');const full=q.type==='limited'&&q.used>=q.limit;
    if(full!==!!S.quotaFull){S.quotaFull=full;if(S.chat)refreshSend();else if(listEls)fillList()}}catch(e){}
}
// The bot's AI has stopped answering (credit, key, provider down): said above the chat list until it answers again.
async function checkBotAI(){
  try{const p=(await apiGet('/v1/ai/status')).botProblem||'';if(p!==(S.botProblem||'')){S.botProblem=p;if(listEls)fillList()}}catch(e){}
}
setInterval(()=>{if(!document.hidden&&S.session){checkQuota();checkBotAI()}},10*60*1000);
function startApp(){
  loadFonts().then(()=>document.body.classList.add('brandfont')).catch(()=>{});
  S.revision=0;S.state=null;S.buckets={};S.open=null;renderList();poll(true);checkUpdate();checkQuota();checkBotAI();
  clearInterval(S.pollTimer);S.pollTimer=setInterval(()=>{if(!document.hidden)poll()},4500);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&S.session){poll();checkUpdate();checkQuota();checkBotAI()}});

// ---- chat list
function lastMs(c){const m=c.messages&&c.messages[0];return ts(m&&m.created)||ts(c.last_inbound)}
function preview(m){
  if(!m)return '';
  if(m.kind==='image')return '📷 รูปภาพ';if(m.kind==='sticker')return 'สติกเกอร์';if(m.kind==='file')return '📎 '+(m.file_name||'ไฟล์');
  return (m.direction==='outbound'?'คุณ: ':'')+(m.body||'').replace(/\s+/g,' ');
}
function visibleList(){
  if(!S.state)return [];
  const me=S.session.id,q=S.search.trim().toLowerCase();
  return S.state.conversations.filter(c=>{
    if(S.section==='mine'&&c.owner!==me)return false;
    if(!chatFilterOK(c))return false;
    if(c.status==='closed'&&S.section==='mine')return false;
    if(q&&!((c.customer||'').toLowerCase().includes(q)||((c.messages&&c.messages[0]&&c.messages[0].body)||'').toLowerCase().includes(q)||(S.hits&&S.hits.q===q&&S.hits.ids.has(c.id))))return false;
    return true;
  }).sort((a,b)=>(isPinned(b)-isPinned(a))||((lastMs(b)||0)-(lastMs(a)||0)));
}
// Chat filters, same as the Mac app's กรองแชท: chat filters must all hold; order-status filters, any one of them.
const CHAT_FILTERS=[['waiting','รอแอดมิน'],['overdue','เกิน 15 นาที'],['action','ต้องดำเนินการ'],['pinned','ปักหมุด']];
const CHAT_ORDER_FILTERS=[['none','ยังไม่มีออเดอร์'],['inquiry','รอคอนเฟิร์ม'],['confirmed','คอนเฟิร์มแล้ว'],['designing','กำลังออกแบบ'],['design_approved','อนุมัติแบบแล้ว'],['in_production','กำลังผลิต'],['ready_to_ship','พร้อมส่ง'],['shipped','ส่งออกแล้ว'],['done','จัดส่งเรียบร้อย'],['cancelled','ยกเลิก']];
const orderPicked=()=>CHAT_ORDER_FILTERS.filter(([k])=>S.filters.has('o:'+k)).map(([k])=>k);
function chatFilterOK(c){
  const f=S.filters,waiting=c.status==='waiting';
  if(f.has('waiting')&&!waiting)return false;
  if(f.has('overdue')&&!(waiting&&(c.waiting_seconds||0)>=900))return false;
  if(f.has('action')&&!c.action_required)return false;
  if(f.has('pinned')&&!isPinned(c))return false;
  const picked=orderPicked();if(!picked.length)return true;
  if(!S.ordStat||!S.ordStat.map)return true; // not loaded yet: the sheet says so
  const st=S.ordStat.map[c.id]||[];
  return picked.some(k=>k==='none'?!st.length:st.includes(k));
}
// For each chat with linked orders, the statuses those orders are in (migration 120); reloaded at most every 30 s.
async function loadOrderStatuses(force){
  if(!orderPicked().length)return;
  const o=S.ordStat;if(o&&(o.busy||(!force&&Date.now()-o.at<30000)))return;
  S.ordStat={...(o||{}),busy:true,at:Date.now()};
  try{S.ordStat={map:await rpc('inbox_conversation_order_statuses',{})||{},at:Date.now(),err:''}}
  catch(e){S.ordStat={...(o||{}),at:Date.now(),busy:false,err:'โหลดสถานะออเดอร์ไม่สำเร็จ: '+(e.message||'ลองอีกครั้ง')}}
  if(listEls&&!S.open&&!S.team)fillList();
  if(S.filterSheet)S.filterSheet();
}
function openChatFilters(){
  const sheet=h('div',{class:'sheet tall'});
  const ov=h('div',{class:'overlay',style:'z-index:40',onclick:ev=>{if(ev.target===ov)close()}},sheet);
  function close(){S.filterSheet=null;ov.remove()}
  function changed(){render();drawFilterBtn();fillList();loadOrderStatuses(true)}
  const chip=(k,text)=>h('button',{type:'button',class:'fchip'+(S.filters.has(k)?' on':''),'aria-pressed':String(S.filters.has(k)),onclick:()=>{S.filters.has(k)?S.filters.delete(k):S.filters.add(k);changed()}},text);
  function render(){
    const err=orderPicked().length&&S.ordStat&&S.ordStat.err;
    sheet.replaceChildren(sheetHead('กรองแชท',close),
      h('div',{class:'fsec'},h('div',{class:'flabel'},'แชท'),h('div',{class:'fwrap'},CHAT_FILTERS.map(([k,t])=>chip(k,t)))),
      h('div',{class:'fsec'},h('div',{class:'flabel'},'สถานะออเดอร์'),h('div',{class:'meta'},'แสดงแชทที่มีออเดอร์ในสถานะที่เลือก ข้อใดข้อหนึ่ง'),
        h('div',{class:'fwrap'},CHAT_ORDER_FILTERS.map(([k,t])=>chip('o:'+k,t))),
        err?h('div',{class:'note err'},err):orderPicked().length&&!(S.ordStat&&S.ordStat.map)?h('div',{class:'meta'},'กำลังโหลดสถานะออเดอร์…'):null),
      h('div',{class:'actions'},h('button',{type:'button',onclick:()=>{S.filters.clear();changed()}},'แสดงทั้งหมด'),
        h('button',{type:'button',class:'go',onclick:close},'ดู '+visibleList().length+' แชท')));
  }
  S.filterSheet=render;render();document.body.append(ov);
}
function drawFilterBtn(){
  const b=document.getElementById('chatfilterbtn');if(!b)return;
  const n=S.filters.size;b.classList.toggle('on',!!n);b.textContent=n?'กรอง '+n:'กรอง';
}
function isPinned(c){return S.state&&Array.isArray(S.state.pinnedConversationIDs)&&S.state.pinnedConversationIDs.includes(c.id)?1:0}
function meAdmin(){return S.state&&S.state.admins&&S.state.admins.find(a=>a.id===S.session.id)}
const onDuty=()=>{const m=meAdmin();return !!(m&&m.on_duty)};

let searchTimer=null;
function serverSearch(){
  clearTimeout(searchTimer);const q=S.search.trim().toLowerCase();
  if(q.length<2){S.hits=null;return}
  searchTimer=setTimeout(async()=>{
    try{const ids=await rpc('inbox_search_messages',{p_query:S.search.trim()});
      if(S.search.trim().toLowerCase()===q){S.hits={q,ids:new Set(ids)};if(listEls&&!S.open&&!S.team)fillList()}}catch(e){}
  },400);
}

// ---- main menu (same items and order as the Mac app's sidebar)
const TABS=[['inbox','chat','กล่องข้อความ'],['mine','user','ของฉัน'],['orders','box','ออเดอร์'],['team','users','ทีม'],['more','more','เพิ่มเติม']];
function unreadFor(k){
  if(!S.state)return k==='team'?S.teamUnread:0;
  if(k==='team')return S.teamUnread||0;
  if(k!=='inbox'&&k!=='mine')return 0;
  return S.state.conversations.filter(c=>k==='inbox'||c.owner===S.session.id).reduce((n,c)=>n+Math.max(0,c.unread_count||0),0);
}
// Bottom tab bar (thumb reach, like iPhone apps); สินค้าและราคา, คลังผลงาน and ตั้งค่า live under เพิ่มเติม.
function menuTabs(active){
  const on=['catalog','portfolio','settings'].includes(active)?'more':active;
  return h('nav',{class:'tabbar menu','aria-label':'เมนูหลัก'},TABS.map(([k,ic,t])=>{
    const n=unreadFor(k);
    return h('button',{type:'button','data-k':k,class:on===k?'on':'','aria-current':on===k?'page':null,onclick:()=>goSection(k)},
      h('span',{class:'tabicon'},icon(ic),h('span',{class:'badge tb','data-badge':k,style:n?'':'display:none'},n>99?'99+':String(n))),h('span',{class:'tablabel'},t));
  }));
}
function refreshBadges(){
  document.querySelectorAll('[data-badge]').forEach(b=>{const n=unreadFor(b.dataset.badge);b.textContent=n>999?'999+':String(n);b.style.display=n?'':'none'});
}
function goSection(k){
  if(S.open&&S.chat&&S.chat.els)saveDraft(S.open,S.chat.els.ta.value);
  nav.reset();
  S.team=null;S.ord=null;S.ph=null;S.open=null;S.chat=null;listEls=null;
  if(k==='inbox'||k==='mine'){S.section=k;renderList();poll(true)}
  else if(k==='orders')openOrdersTab();
  else if(k==='team')openTeam();
  else if(k==='catalog')openCatalog();
  else if(k==='portfolio')openPortfolio();
  else if(k==='settings')openSettings();
  else if(k==='more')openMore();
  else if(k==='watch')openWatch();
  else if(k==='overview')openOverview();
  else if(k==='customers')openCustomers();
  else openPlaceholder(k);
}
function openMore(){
  S.ph='more';
  const item=(ic,t,sub,k)=>h('button',{type:'button',class:'moreitem',onclick:()=>goSection(k)},icon(ic),h('span',{class:'mi'},h('b',null,t),h('small',null,sub)),h('span',{class:'chev'},'›'));
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'เพิ่มเติม')),menuTabs('more'),
    h('div',{class:'ordersbody full'},
      S.session.role==='owner'?item('chart','ภาพรวมร้าน','ยอดขาย สินค้าขายดี ช่องทาง ยอดค้างชำระ','overview'):null,
      item('users','ลูกค้า','ประวัติการสั่ง ลูกค้าสั่งซ้ำ ลูกค้าที่เงียบไป','customers'),
      item('sparkle','สถานะออเดอร์ (AI)','AI อ่านแชทแล้วบอกว่าร้านยังค้างอะไรลูกค้า','watch'),
      item('tag','สินค้าและราคา','ขนาด ราคา ส่วนลด ค่าจัดส่ง','catalog'),
      item('image','คลังผลงาน','รูปผลงานและตารางราคา','portfolio'),
      item('gear','ตั้งค่า','โปรไฟล์ ร้าน แอดมิน แชทบอท แจ้งเตือน','settings')));
}
const PLACEHOLDER={settings:['ตั้งค่า','โปรไฟล์ เปลี่ยนรหัสผ่าน และตั้งค่าร้าน']};
function openPlaceholder(k){
  S.ph=k;const [title,desc]=PLACEHOLDER[k]||[k,''];
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,title)),menuTabs(k),h('div',{class:'empty'},desc+' — กำลังเตรียมบนมือถือ ใช้ในแอป Mac ไปก่อน'));
}
let listEls=null;
function renderList(){
  const s=S.session;if(!s)return;
  if(!listEls||!root.contains(listEls.list)){
    const search=h('input',{type:'search',placeholder:'ค้นหาชื่อลูกค้าหรือข้อความ',value:S.search,oninput:e=>{S.search=e.target.value;fillList();serverSearch()}});
    const tabs=menuTabs(S.section);
    const wait=h('button',{type:'button',id:'chatfilterbtn',class:'waitbtn'+(S.filters.size?' on':''),onclick:openChatFilters},S.filters.size?'กรอง '+S.filters.size:'กรอง');
    const list=h('div',{class:'list'});
    const net=h('div',{class:'note err',id:'neterr',style:'display:none'});
    root.replaceChildren(
      h('div',{class:'bar'},logoImg(),h('h1',null,S.section==='mine'?'ข้อความของฉัน':'กล่องข้อความ'),h('button',{type:'button',id:'shiftbtn',class:'shiftpill',onclick:toggleShift},h('span',{class:'dot'}),h('span',{class:'st'},'เวร'))),
      tabs,h('div',{class:'search'},search,wait),net,list);
    listEls={list,tabs,net};pullRefresh(list,()=>poll(true));
  }
  fillList();
  if(S.restoreScroll){S.restoreScroll=false;listEls.list.scrollTop=S.listScroll||0}
}
function fillList(){
  const {list}=listEls;
  refreshBadges();
  let qn=document.getElementById('quotanote');
  if(S.quotaFull&&!qn&&listEls.net){qn=h('div',{class:'note err',id:'quotanote'},'โควต้าข้อความ LINE เดือนนี้เต็มแล้ว ตอบลูกค้าใน LINE OA ',h('a',{class:'oalink',href:'https://chat.line.biz/',target:'_blank',rel:'noopener noreferrer'},'เปิด LINE OA Manager'));listEls.net.before(qn)}
  else if(!S.quotaFull&&qn)qn.remove();
  let bn=document.getElementById('botnote');
  if(S.botProblem&&listEls.net){if(!bn){bn=h('div',{class:'note err',id:'botnote'});listEls.net.before(bn)}bn.textContent='บอท AI ตอบไม่ได้: '+S.botProblem}
  else if(bn)bn.remove();
  const sb=document.getElementById('shiftbtn');if(sb){sb.classList.toggle('on',onDuty());sb.querySelector('.st').textContent=onDuty()?'เข้าเวรอยู่':'ออกเวร'}
  if(!S.state){list.replaceChildren(...skel(7));return}
  const items=visibleList();
  if(!items.length){list.replaceChildren(h('div',{class:'empty'},S.search.trim()?'ไม่พบแชทที่ตรงกับ “'+S.search.trim()+'” ลองค้นด้วยชื่อหรือข้อความอื่น':S.filters.size?'ไม่มีแชทที่ตรงกับตัวกรอง แตะ “กรอง” เพื่อเปลี่ยน':S.section==='mine'?'ยังไม่มีแชทที่คุณดูแล รับแชทได้จากเมนู ⋯ ในแชท':'ยังไม่มีแชท'));return}
  // Rows and avatars are reused while nothing in them changed: rebuilding them on every poll made profile pictures flicker.
  const nodes=items.map(c=>{
    const m=c.messages&&c.messages[0];
    const sig=[c.customer,isPinned(c),listTime(lastMs(c)),preview(m),c.status,c.action_required,c.owner,c.owner?adminName(c.owner):'',c.unread_count,c.profile_picture].join('|');
    const hit=rowCache.get(c.id);
    if(hit&&hit.sig===sig)return hit.el;
    const el=h('button',{type:'button',class:'row',onclick:()=>openChat(c.id)},avatarFor(c),
      h('div',{class:'rowmain'},
        h('div',{class:'rowtop'},h('div',{class:'rowname'},(isPinned(c)?'📌 ':'')+(c.customer||'ลูกค้า')),h('div',{class:'rowtime'},listTime(lastMs(c)))),
        h('div',{class:'rowbottom'},h('div',{class:'rowpreview'},preview(m)),
          c.status==='waiting'?h('span',{class:'chip wait'},'รอตอบ'):null,
          c.action_required?h('span',{class:'chip wait'},'⚑'):null,
          c.owner?h('span',{class:'chip'},c.owner===S.session.id?'ฉัน':adminName(c.owner)):null,
          c.unread_count?h('span',{class:'badge'},c.unread_count>99?'99+':c.unread_count):null)));
    rowCache.set(c.id,{sig,el});
    return el;
  });
  const same=nodes.length===list.children.length&&nodes.every((n,k)=>list.children[k]===n);
  if(!same){const top=list.scrollTop;list.replaceChildren(...nodes);list.scrollTop=top}
}
const rowCache=new Map(),avatarCache=new Map();
function avatarFor(c){
  const url=typeof c.profile_picture==='string'&&/^https:\/\//.test(c.profile_picture)?c.profile_picture:'';
  const key=c.id+'|'+url+'|'+(c.customer||'');
  let el=avatarCache.get(key);
  if(!el){
    el=h('div',{class:'avatar'},(c.customer||'?').trim().charAt(0).toUpperCase());
    if(url){const im=h('img',{src:url,alt:'',decoding:'async',referrerpolicy:'no-referrer'});im.onerror=()=>im.remove();el.append(im)}
    avatarCache.set(key,el);
  }
  return el;
}

// ---- chat view
async function openChat(id){
  if(listEls&&listEls.list)S.listScroll=listEls.list.scrollTop;
  if(nav.stack.length)nav.reset();
  nav.push(closeChatNow,null);
  S.open=id;listEls=null;
  S.chat={id,messages:[],hasMore:false,loading:true,els:null};
  if(S.pending&&S.pending.sent)S.pending=null;
  buildChat();
  return loadChat(S.chat);
}
// The first page of a chat. The answer belongs to the chat that asked for it: another one may be open by now.
async function loadChat(ch){
  if(ch.busy)return;ch.busy=true;ch.failed=false;
  if(!ch.els.msgs.querySelector('.skel'))ch.els.msgs.replaceChildren(...skel(6,'msg'));
  try{
    const p=await rpc('inbox_message_page',{p_id:ch.id});
    if(S.chat!==ch)return;
    ch.messages=p.messages;ch.hasMore=p.has_more;ch.loading=false;
    // The first message I have not read yet gets a divider and the chat opens there.
    const c=conv(ch.id),unread=c?c.unread_count||0:0;
    if(unread>0){const inb=p.messages.filter(m=>m.direction==='inbound');
      const first=unread>=inb.length?inb[0]:inb[inb.length-unread];if(first&&unread<=inb.length)ch.unreadFromId=first.id}
    drawMessages(true);markRead();
  }catch(e){
    // Not left blank: says so, retries by itself on the next successful poll, and has a button.
    if(S.chat===ch){ch.failed=true;ch.els.msgs.replaceChildren(h('div',{class:'empty'},'โหลดข้อความไม่สำเร็จ: '+(e.message||'')),h('button',{type:'button',class:'older',onclick:()=>loadChat(ch)},'ลองใหม่'))}
  }finally{ch.busy=false}
}
function closeChatNow(){
  if(S.chat&&S.chat.els&&!(pendingFor(S.open)&&!S.chat.els.ta.value))saveDraft(S.open,S.chat.els.ta.value);
  S.open=null;S.chat=null;S.ord=null;S.restoreScroll=true;renderList();poll();
}
function closeChat(){nav.back(closeChatNow)}
// unsent text is kept per chat on this phone
const DRAFT='standbyy.cdraft.';
function loadDraft(id){try{return localStorage.getItem(DRAFT+id)||''}catch(e){return ''}}
function saveDraft(id,text){try{if(text)localStorage.setItem(DRAFT+id,text);else localStorage.removeItem(DRAFT+id)}catch(e){}}
// A text on its way out. Its draft stays on the phone until the server confirms it, so closing the app cannot lose it.
function pendingFor(id){const p=S.pending;return p&&p.chat===id?p:null}
function buildChat(){
  const c=conv(S.open)||{};
  const ta=h('textarea',{rows:1,placeholder:'พิมพ์ข้อความ…',enterkeyhint:'enter',oninput:()=>{ta.style.height='auto';ta.style.height=Math.min(ta.scrollHeight,120)+'px';refreshSend()}});
  const send=h('button',{type:'button',class:'send','aria-label':'ส่ง',onclick:()=>askSend()},icon('send'));
  const msgs=h('div',{class:'msgs'});
  const note=h('div',{class:'note',style:'display:none'});
  const file=h('input',{type:'file',accept:'image/*',multiple:true,style:'display:none',onchange:()=>{const fs=[...file.files];file.value='';if(fs.length)askSendImages(fs)}});
  const docs=h('input',{type:'file',accept:FILE_EXTS.map(x=>'.'+x).join(','),multiple:true,style:'display:none',onchange:()=>{const fs=[...docs.files];docs.value='';if(fs.length)askSendFiles(fs)}});
  const plus=h('button',{type:'button',class:'attach plus','aria-label':'เพิ่ม',onclick:()=>{
    if(sendBlock()){toast(sendBlock());return}
    const overlay=h('div',{class:'overlay',onclick:ev=>{if(ev.target===overlay)overlay.remove()}});
    const item=(ic,text,fn)=>h('button',{type:'button',class:'menuitem withicon',onclick:()=>{overlay.remove();fn()}},icon(ic),text);
    overlay.append(h('div',{class:'sheet'},sheetHead('เพิ่มในแชท',()=>overlay.remove()),
      item('camera','ส่งรูปจากเครื่อง',()=>{if(!S.sending)file.click()}),
      (c.id||'').startsWith('line:')?item('file','ส่งไฟล์ (PDF, Word, Excel, AI ฯลฯ)',()=>{if(!S.sending)docs.click()}):null,
      item('image','คลังผลงานและตารางราคา',()=>openPortfolio(true)),
      item('bolt','ข้อความด่วน',openQuick),
      item('sparkle','ร่างคำตอบด้วย AI',askAI),
      item('wand','AI Tool สร้างรูป',openAITool)));
    document.body.append(overlay);
  }},icon('plus'));
  const comp=h('div',{class:'composer'},plus,file,docs,ta,send);
  const own=S.chat,pend=pendingFor(own.id),draft=loadDraft(own.id);
  ta.value=pend&&draft===pend.body?'':draft;
  ta.addEventListener('input',()=>{saveDraft(own.id,ta.value);if(own.err){own.err='';refreshSend()}});
  if(S.chat.loading)msgs.replaceChildren(...skel(6,'msg'));
  S.chat.els={ta,send,msgs,note,comp,replybar:null,title:h('h1',null,c.customer||'แชท')};
  const down=h('button',{type:'button',class:'downbtn','aria-label':'เลื่อนลงข้อความล่าสุด',onclick:()=>{msgs.scrollTo({top:msgs.scrollHeight,behavior:'smooth'})}},'↓',h('span',{class:'dcount'}));
  S.chat.els.down=down;
  const wrap=h('div',{class:'chatwrap'},msgs,down);
  // Pictures get their height when they load: stay at the bottom if that is where the reader was.
  own.stick=true;
  msgs.addEventListener('load',()=>{if(own.stick)msgs.scrollTop=msgs.scrollHeight},true);
  msgs.addEventListener('scroll',()=>{
    if(!own.fitting)own.stick=msgs.scrollHeight-msgs.scrollTop-msgs.clientHeight<120;
    const far=msgs.scrollHeight-msgs.scrollTop-msgs.clientHeight>240;
    down.classList.toggle('show',far);
    if(!far&&S.chat){S.chat.newBelow=0;down.querySelector('.dcount').textContent=''}
  },{passive:true});
  root.replaceChildren(h('div',{class:'bar'},h('button',{type:'button',class:'back','aria-label':'กลับ',onclick:closeChat},'‹'),S.chat.els.title,h('button',{type:'button',onclick:openChatOrders},'ออเดอร์'),h('button',{type:'button','aria-label':'เมนูแชท',onclick:openChatMenu},'⋯')),note,wrap,comp);
  refreshSend();
  if(ta.value){ta.style.height='auto';ta.style.height=Math.min(ta.scrollHeight,120)+'px'}
}
function sendBlock(){
  const c=conv(S.open);
  if(!S.state)return 'กำลังโหลด…';
  if(!S.state.lineSendingEnabled)return 'การส่งข้อความ LINE ปิดอยู่';
  if(!c)return 'ไม่พบแชท';
  if(c.status==='closed')return 'แชทนี้ปิดแล้ว';
  if(S.quotaFull)return QUOTA_MSG;
  if(c.owner&&c.owner!==S.session.id)return 'แชทนี้เป็นของ '+adminName(c.owner)+' อ่านได้ แต่ส่งไม่ได้';
  return '';
}
function refreshSend(){
  const e=S.chat&&S.chat.els;if(!e)return;
  const why=sendBlock();
  e.send.disabled=!!why||S.sending||!e.ta.value.trim();
  e.ta.disabled=!!why&&why!=='กำลังโหลด…'&&false;
  if(why){
    e.note.className=why===QUOTA_MSG?'note err':'note';
    e.note.replaceChildren(why);
    if(why===QUOTA_MSG){const c=conv(S.open);const url=c&&c.line_chat_url&&/^https:\/\/chat\.line\.biz\//.test(c.line_chat_url)?c.line_chat_url:'https://chat.line.biz/';
      e.note.append(h('a',{class:'oalink',href:url,target:'_blank',rel:'noopener noreferrer'},c&&c.line_chat_url?'เปิดแชทนี้ใน LINE OA':'เปิด LINE OA Manager'))}
    e.note.style.display='';
  }else if(S.chat.err){e.note.textContent=S.chat.err;e.note.className='note err';e.note.style.display=''}
  else e.note.style.display='none';
}
// Kept on the chat, so the next refresh does not hide it; goes away when the admin types again or a send works.
function noteChat(t,id){
  if(id&&S.open!==id){toast(t);return}
  const e=S.chat&&S.chat.els;if(!e)return;
  S.chat.err=t;e.note.textContent=t;e.note.className='note err';e.note.style.display='';
}
// ch.messages is kept in the order pages arrive. Loaded = by sequence (the newest one fetched), shown = by time.
const maxSeq=list=>list.reduce((a,m)=>m.sequence!=null&&m.sequence>a?m.sequence:a,0);
const earliestByTime=list=>list.reduce((a,m)=>!a||(ts(m.created)||0)<(ts(a.created)||0)||((ts(m.created)||0)===(ts(a.created)||0)&&m.sequence<a.sequence)?m:a,null);
function updateChat(){
  const c=conv(S.open);
  if(c&&S.chat&&S.chat.els)S.chat.els.title.replaceChildren(c.customer||'แชท');
  refreshSend();
  if(!S.chat)return;
  if(S.chat.loading){if(S.chat.failed)loadChat(S.chat);return}
  if(S.chat.fetching)return;
  const last=Math.max(maxSeq(S.chat.messages),S.chat.checked||0);
  const m=c&&c.messages&&c.messages[0];
  if(m&&m.sequence!=null&&m.sequence<=last&&(c.unread_count||0)===0)return;
  fetchNew();
}
function fetchNew(){
  const ch=S.chat;if(!ch||ch.loading)return Promise.resolve();
  if(!ch.fetching)ch.fetching=fetchPages(ch).finally(()=>{ch.fetching=null});
  return ch.fetching;
}
async function fetchPages(ch){
  try{
    for(let i=0;i<5;i++){
      const last=Math.max(maxSeq(ch.messages),ch.checked||0);
      const p=await rpc('inbox_message_page',{p_id:ch.id,p_after:last});
      ch.checked=Math.max(last,maxSeq(p.messages));
      if(S.chat!==ch)return;
      if(!p.messages.length)break;
      const seen=new Set(ch.messages.map(x=>x.id));
      // Older (by time) than what is shown: left for "load older", which pages by time, so there is no gap.
      const first=ch.hasMore&&ch.messages.length?ts(earliestByTime(ch.messages).created):null;
      const fresh=p.messages.filter(x=>!seen.has(x.id)&&(first==null||(ts(x.created)||0)>=first));
      ch.messages.push(...fresh);
      drawMessages(false);
      if(!p.has_more)break;
    }
    markRead();
  }catch(e){}
}
let lastRead=null;
function markRead(){
  const c=conv(S.open);if(!c||!S.chat||!S.chat.messages.length)return;
  const cursor=Math.max(maxSeq(S.chat.messages),S.chat.checked||0);
  if(!(c.unread_count>0)&&c.read_cursor!=null&&c.read_cursor>=cursor)return;
  if(lastRead===S.open+':'+cursor)return;lastRead=S.open+':'+cursor;
  api('/v1/read',{id:S.open,cursor}).then(()=>{c.unread_count=0;updateTitle()}).catch(()=>{lastRead=null});
}
// pictures: fetched with the session and kept as object addresses (the page never puts a token in an address)
const pics=new Map();
// A chat picture never changes, so each is downloaded once and kept on this phone (newest PIC_KEEP of them, one
// store per admin): reloading the app or reopening a chat does not use up the server's data allowance again.
// Signing out deletes them all.
const PIC_STORE='standbyy-pics-',PIC_KEEP=400;
async function keptPic(url){try{const r=await(await caches.open(PIC_STORE+S.session.id)).match(url);return r?await r.blob():null}catch(e){return null}}
async function keepPic(url,blob){
  try{
    const c=await caches.open(PIC_STORE+S.session.id);
    await c.put(url,new Response(blob,{headers:{'Content-Type':blob.type||'image/jpeg'}}));
    const all=await c.keys();for(const old of all.slice(0,Math.max(0,all.length-PIC_KEEP)))await c.delete(old);
  }catch(e){}
}
async function forgetPics(){try{for(const k of await caches.keys())if(k.startsWith(PIC_STORE))await caches.delete(k)}catch(e){}}
function loadPic(id){
  const k=id;if(pics.has(k))return pics.get(k);
  const url=API+'/v1/message-image?id='+encodeURIComponent(id);
  const p=authed(async()=>{
    const kept=await keptPic(url);if(kept)return URL.createObjectURL(kept);
    const r=await fetch(url,{headers:{Authorization:'Bearer '+S.session.token},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw new ApiError(r.status,'เปิดรูปไม่ได้');
    const blob=await r.blob();keepPic(url,blob);
    return URL.createObjectURL(blob);
  }).catch(e=>{pics.delete(k);throw e});
  pics.set(k,p);return p;
}
function picNode(m){
  const img=h('img',{class:'pic',alt:'รูปภาพ',loading:'lazy'});
  const box=h('div',{class:'picbox'},img);
  const fail=()=>{box.replaceChildren(h('button',{type:'button',class:'older','data-fail':'1',onclick:()=>{pics.delete(m.id);box.replaceChildren(picNode(m))}},'รูปยังไม่พร้อม แตะเพื่อลองใหม่'))};
  if(m.media_id){loadPic(m.id).then(u=>{img.src=u;img.onclick=()=>viewPic(u)}).catch(fail)}
  else if(typeof m.body==='string'&&/^https:\/\//.test(m.body)){img.referrerPolicy='no-referrer';img.src=m.body;img.onclick=()=>viewPic(m.body);img.onerror=fail}
  else fail();
  return box;
}
function viewPic(src){
  const o=h('div',{class:'overlay viewer',onclick:()=>o.remove()},h('img',{src,alt:'รูปภาพ'}),h('div',{class:'layerclose'},closeBtn(()=>o.remove(),true)));
  document.body.append(o);
}
function stickerNode(m){
  const d=m.sticker_data||{};
  const id=String(d.stickerID||d.sticker_id||'');
  if(!/^[0-9]{1,20}$/.test(id))return h('div',{class:'bubble media'},'สติกเกอร์');
  return h('img',{class:'sticker',alt:'สติกเกอร์',referrerPolicy:'no-referrer',loading:'lazy',src:'https://stickershop.line-scdn.net/stickershop/v1/sticker/'+id+'/android/sticker.png'});
}
function jumpTo(id){
  const box=S.chat&&S.chat.els&&S.chat.els.msgs;
  const el=box&&box.querySelector('[data-mid="'+CSS.escape(id)+'"]');
  if(!el){toast('ข้อความนั้นเก่ากว่าที่โหลดไว้ กด "โหลดข้อความเก่ากว่า"');return}
  el.scrollIntoView({block:'center',behavior:'smooth'});
  el.classList.add('flash');setTimeout(()=>el.classList.remove('flash'),1600);
}
// LINE emoji inside a customer's text (migration 115): LINE says where each sits (UTF-16 index and length) and which
// picture it is. One whose range is out of bounds, overlaps another or does not cover "(…)" alt text stays as text.
// web addresses in message text open in a new tab (trailing punctuation stays text)
const URL_RE=/\b(?:https?:\/\/|www\.)[^\s<>"'“”]+/gi;
function linkText(s){
  if(typeof s!=='string'||!/https?:\/\/|www\./i.test(s))return [s];
  const out=[];let at=0;
  for(const mt of s.matchAll(URL_RE)){
    let u=mt[0];const trail=(u.match(/[.,!?;:)\]}>…]+$/)||[''])[0];
    if(trail&&!(trail.startsWith(')')&&u.includes('(')))u=u.slice(0,u.length-trail.length);
    if(!u)continue;
    if(mt.index>at)out.push(s.slice(at,mt.index));
    const href=/^www\./i.test(u)?'https://'+u:u;
    out.push(h('a',{class:'msglink',href,target:'_blank',rel:'noopener noreferrer',onclick:e=>e.stopPropagation()},u));
    at=mt.index+u.length;
  }
  if(at<s.length)out.push(s.slice(at));
  return out;
}
function emojiText(body,emojis){return emojiParts(body,emojis).flatMap(x=>typeof x==='string'?linkText(x):[x])}
function emojiParts(body,emojis){
  if(!Array.isArray(emojis)||!emojis.length)return [body];
  const out=[];let at=0;
  for(const e of [...emojis].sort((a,b)=>a.index-b.index)){
    const end=e.index+e.length;
    if(!(e.index>=at&&e.length>0&&end<=body.length))continue;
    const alt=body.slice(e.index,end);if(!(alt.startsWith('(')&&alt.endsWith(')')))continue;
    if(!/^[0-9a-f]{24}$/.test(e.product_id||'')||!/^[0-9]{1,6}$/.test(e.emoji_id||''))continue;
    if(e.index>at)out.push(body.slice(at,e.index));
    out.push(h('img',{class:'lemoji',alt,src:'https://stickershop.line-scdn.net/sticonshop/v1/sticon/'+e.product_id+'/iPhone/'+e.emoji_id+'.png',referrerpolicy:'no-referrer',loading:'lazy'}));
    at=end;
  }
  if(at<body.length)out.push(body.slice(at));
  return out;
}
function bubble(m){
  const media=m.kind&&m.kind!=='text';
  const label=m.kind==='file'||m.kind==='file_unsupported'?'📎 '+(m.file_name||'ไฟล์'):m.kind==='video'?'🎬 วิดีโอ':m.kind==='audio'?'🎤 เสียง':null;
  const isPic=m.kind==='image'||m.kind==='line_image';
  const kids=[];
  if(m.reply_to){
    const t=S.chat&&S.chat.messages.find(x=>x.id===m.reply_to);
    const snip=t?(t.kind==='image'||t.kind==='line_image'?'📷 รูปภาพ':t.kind==='sticker'?'สติกเกอร์':(t.body||'')):'ข้อความที่ตอบกลับ';
    kids.push(h('button',{type:'button',class:'quote',onclick:()=>jumpTo(m.reply_to)},snip));
  }
  let main;
  if(isPic)main=picNode(m);
  else if(m.kind==='sticker')main=stickerNode(m);
  else if(m.kind==='location'&&m.location&&isFinite(m.location.lat)&&isFinite(m.location.lng)){const l=m.location;
    main=h('a',{class:'bubble filebtn',href:'https://www.google.com/maps/search/?api=1&query='+Number(l.lat)+','+Number(l.lng),target:'_blank',rel:'noopener'},
      '📍 '+(l.title||l.address||'ตำแหน่งที่แชร์')+(l.title&&l.address?' · '+l.address:'')+' · แตะเพื่อเปิดแผนที่')}
  else if((m.kind==='file')&&m.media_id)main=h('button',{type:'button',class:'bubble filebtn',onclick:ev=>downloadFile(m,ev.currentTarget)},'📎 '+(m.file_name||'ไฟล์')+' · แตะเพื่อเปิด');
  else if(m.kind==='line_failed')main=h('div',{class:'bubble failed'},h('span',{class:'failtag'},'❔ ไม่ทราบผล (อาจถึงลูกค้าแล้ว ตรวจใน LINE OA)'),' ',m.body||'');
  else main=h('div',{class:'bubble'+(media&&!m.body?' media':'')},m.body?emojiText(m.body,m.emojis):label||'');
  const who=m.direction==='outbound'?(m.bot?h('span',{class:'bot'},'บอท'):(m.sender?h('span',{class:'who'},m.sender):'')):'';
  const canQuote=m.quotable===true&&/^line:/.test(S.open||'');
  const el=h('div',{class:'msg '+(m.direction==='outbound'?'out':'in')+(m.bot?' bot':''),'data-mid':m.id},
    kids.length?h('div',{class:'bubble'},kids,main.className==='bubble'?[...main.childNodes]:main):main,
    h('div',{class:'meta'},who,h('span',null,hm(ts(m.created)||Date.now()))));;
  attachMsgGestures(el,m,canQuote);
  return el;
}
function pendingArrived(p,ch){return ch.messages.some(m=>m.direction==='outbound'&&(m.sequence==null||m.sequence>p.seq)&&(m.body||'').trim()===p.body)}
function drawMessages(toBottom){
  const ch=S.chat;if(!ch||!ch.els)return;
  const box=ch.els.msgs;
  const nearBottom=box.scrollHeight-box.scrollTop-box.clientHeight<120;
  const prevH=box.scrollHeight,prevTop=box.scrollTop;
  const nodes=[],old=ch.nodes||new Map(),used=new Map();
  // A row is reused while its message is the same: rebuilding all of them made pictures flash and the page jump.
  const keep=(k,sig,make)=>{const hit=old.get(k);const v=hit&&hit.sig===sig&&!hit.el.querySelector('[data-fail]')?hit:{sig,el:make()};used.set(k,v);nodes.push(v.el)};
  if(ch.hasMore)keep('older','',()=>h('button',{type:'button',class:'older',onclick:loadOlder},'โหลดข้อความเก่ากว่า'));
  let day=null;
  const byId=new Map(ch.messages.map(m=>[m.id,m]));
  // Shown by time; ch.messages stays in server order (sequence) for paging. Messages typed in LINE OA Manager
  // are imported a little after they were sent.
  const shown=ch.messages.map((m,i)=>[m,i,ts(m.created)||Infinity]).sort((a,b)=>(a[2]===b[2]?0:a[2]-b[2])||((a[0].sequence||Infinity)-(b[0].sequence||Infinity))||(a[1]-b[1])).map(x=>x[0]);
  for(const m of shown){
    const t=ts(m.created)||Date.now(),k=dayKey(t);
    if(k!==day){day=k;const label=dayLabel(t);keep('d:'+k,label,()=>h('div',{class:'day'},label))}
    if(ch.unreadFromId&&m.id===ch.unreadFromId)keep('new','',()=>h('div',{class:'day newdiv',id:'newdiv'},'ข้อความใหม่'));
    keep('m:'+m.id,JSON.stringify([m,m.reply_to?byId.get(m.reply_to)||null:null]),()=>bubble(m));
  }
  const p=pendingFor(ch.id);
  if(p&&!pendingArrived(p,ch))keep('p:'+p.key,p.sent?'1':'0',()=>h('div',{class:'msg out pending'},h('div',{class:'bubble'},p.body),h('div',{class:'meta'},p.sent?'ส่งแล้ว':'กำลังส่ง…')));
  ch.nodes=used;
  let cur=box.firstChild;
  const want=new Set(nodes);
  for(const n of nodes){
    while(cur&&cur!==n&&!want.has(cur)){const x=cur;cur=cur.nextSibling;x.remove()}
    if(cur===n)cur=cur.nextSibling;else box.insertBefore(n,cur);
  }
  while(cur){const x=cur;cur=cur.nextSibling;x.remove()}
  if(ch.keepOffset){box.scrollTop=box.scrollHeight-prevH+prevTop;ch.keepOffset=false}
  else if(toBottom&&ch.unreadFromId&&!ch.jumped&&document.getElementById('newdiv')){ch.jumped=true;box.scrollTop=Math.max(0,document.getElementById('newdiv').offsetTop-70)}
  else if(toBottom||nearBottom)box.scrollTop=box.scrollHeight;
  else{box.scrollTop=prevTop;
    if(ch.lastCount!=null&&ch.messages.length>ch.lastCount&&ch.els&&ch.els.down){ch.newBelow=(ch.newBelow||0)+(ch.messages.length-ch.lastCount);const dc=ch.els.down.querySelector('.dcount');dc.textContent=String(ch.newBelow);ch.els.down.classList.add('show')}}
  ch.stick=box.scrollHeight-box.scrollTop-box.clientHeight<120;
  ch.lastCount=ch.messages.length;
  botCheck();
}
// ---- บอทเสนอ: the bot's proposed answer for the open LINE chat (migration 102), above the message box until an
// admin answers. "ใช้คำตอบนี้" puts it into the message box; the admin still checks and sends it. Same as the Mac card.
const botDismissed=new Set();
function botCheck(){
  const ch=S.chat;if(!ch||!ch.els||!/^line:/.test(ch.id||S.open||''))return;
  const last=ch.messages.length?ch.messages.reduce((a,b)=>((ts(b.created)||0)>=(ts(a.created)||0)?b:a)):null;
  const key=(S.open||'')+'|'+(last?last.id:'');
  if(ch.botKey===key){botDraw();return}
  ch.botKey=key;const token={};ch.botToken=token;ch.botExpanded=false;
  const question=last&&last.direction!=='outbound'?last:null;
  (async()=>{
    // The bot answers a few seconds after the customer stops typing: while a recent customer message has no
    // proposal yet, ask again every 10 seconds for two minutes.
    for(let i=0;i<12;i++){
      if(i)await new Promise(r=>setTimeout(r,10000));
      if(S.chat!==ch||ch.botToken!==token)return;
      let s;try{s=(await rpc('inbox_bot_suggestion',{p_conversation:S.open})||{}).suggestion||null}catch(e){return}
      if(S.chat!==ch||ch.botToken!==token)return;
      ch.bot=s;botDraw();
      const qt=question&&ts(question.created);
      if(!qt||Date.now()-qt>180000)return;
      if(s&&ts(s.created)>=qt-1000)return;
    }
  })();
}
function botDraw(){
  const ch=S.chat;if(!ch||!ch.els)return;const e=ch.els;
  if(e.botcard){e.botcard.remove();e.botcard=null}
  const s=ch.bot;if(!s||botDismissed.has(s.id))return;
  const c=conv(S.open)||{};
  const long=s.text.length>160||(s.text.match(/\n/g)||[]).length>3;
  const txt=h('div',{class:'bottext'+(long&&!ch.botExpanded?' clamp':'')},s.text);
  const topic=s.topic==='product'?'สินค้า ขนาด ราคา':s.topic==='other'?'เรื่องอื่น':s.topic||'';
  const canUse=!c.owner||c.owner===S.session.id;
  e.botcard=h('div',{class:'botcard'},
    h('div',{class:'bothead'},h('span',{class:'bottag'},icon('sparkle'),'บอทเสนอ'),topic?h('span',{class:'meta'},'• '+topic):null,h('span',{style:'flex:1'}),
      long?h('button',{type:'button',class:'linkbtn',onclick:()=>{ch.botExpanded=!ch.botExpanded;botDraw()}},ch.botExpanded?'ย่อ':'ดูทั้งหมด'):null,
      closeBtn(()=>{botDismissed.add(s.id);botDraw()})),
    txt,
    h('button',{type:'button',class:'primary small',disabled:!canUse,onclick:()=>{
      const ta=e.ta,cur=ta.value.trim();ta.value=cur?ta.value.replace(/\s+$/,'')+'\n\n'+s.text:s.text;
      saveDraft(S.open,ta.value);ta.dispatchEvent(new Event('input'));botDismissed.add(s.id);botDraw();ta.focus();
    }},canUse?'ใช้คำตอบนี้':'แชทนี้มีผู้ดูแลอื่น'));
  (e.replybar||e.comp).before(e.botcard);
}
async function loadOlder(){
  const ch=S.chat;if(!ch||!ch.messages.length)return;
  try{
    const p=await rpc('inbox_message_page',{p_id:ch.id,p_before:earliestByTime(ch.messages).sequence});
    if(S.chat!==ch)return;
    ch.messages=p.messages.concat(ch.messages);ch.hasMore=p.has_more;ch.keepOffset=true;drawMessages(false);
  }catch(e){toast(e.message)}
}

// Like LINE/iMessage: swipe a customer message to the right to reply, or press and hold for a small menu.
function skel(n,kind){return Array.from({length:n},(_,i)=>kind==='msg'?h('div',{class:'skel sk-msg'+(i%2?' r':'')}):h('div',{class:'skel sk-row'},h('div',{class:'sk-av'}),h('div',{class:'sk-lines'},h('i'),h('i'))))}
function attachMsgGestures(el,m,canQuote){
  let x0=null,y0=null,dx=0,timer=null,moved=false;
  const reset=()=>{el.style.transform='';el.classList.remove('swiping','armed');clearTimeout(timer)};
  el.addEventListener('touchstart',e=>{if(e.touches.length!==1)return;x0=e.touches[0].clientX;y0=e.touches[0].clientY;dx=0;moved=false;
    timer=setTimeout(()=>{if(!moved){reset();msgMenu(m,canQuote)}},500)},{passive:true});
  el.addEventListener('touchmove',e=>{if(x0==null)return;const mx=e.touches[0].clientX-x0,my=e.touches[0].clientY-y0;
    if(Math.abs(mx)>8||Math.abs(my)>8){moved=true;clearTimeout(timer)}
    if(!canQuote||Math.abs(my)>Math.abs(mx))return;dx=Math.max(0,Math.min(70,mx));el.classList.add('swiping');el.classList.toggle('armed',dx>50);el.style.transform='translateX('+dx+'px)'},{passive:true});
  el.addEventListener('touchend',()=>{const go=canQuote&&dx>50;reset();x0=null;if(go){if(navigator.vibrate)try{navigator.vibrate(8)}catch(e){}setReply(m)}});
  el.addEventListener('touchcancel',()=>{reset();x0=null});
  el.addEventListener('contextmenu',e=>{e.preventDefault();msgMenu(m,canQuote)});
}
function msgMenu(m,canQuote){
  const text=m.body&&(!m.kind||m.kind==='text'||m.kind==='line_push')?m.body:'';
  const overlay=h('div',{class:'overlay',onclick:ev=>{if(ev.target===overlay)overlay.remove()}});
  const item=(t,fn)=>h('button',{type:'button',class:'menuitem',onclick:()=>{overlay.remove();fn()}},t);
  const items=[];
  if(canQuote)items.push(item('ตอบข้อความนี้',()=>setReply(m)));
  // Like the Mac app's … menu: save the message as an order's shipping address or tracking number.
  const loc=m.kind==='location'&&m.location?m.location:null;
  const addr=loc?[loc.title,loc.address].filter(Boolean).join(' '):text;
  if(S.open&&addr)items.push(item('บันทึกที่อยู่จัดส่ง',()=>saveShipFromMsg(S.open,addr,false)));
  if(S.open&&text)items.push(item('บันทึกแทรคกิ้ง',()=>saveShipFromMsg(S.open,text,true)));
  if(S.open&&(m.kind==='image'||m.kind==='line_image')&&(m.media_id||/^https:\/\//.test(m.body||'')))items.push(item('ส่งไป AI Tool',()=>sendPicToAI(m)));
  if(text)items.push(item('คัดลอกข้อความ',()=>{try{navigator.clipboard.writeText(text).then(()=>toast('คัดลอกแล้ว'))}catch(e){toast('คัดลอกไม่ได้')}}));
  if(!items.length)return;
  overlay.append(h('div',{class:'sheet'},sheetHead('ข้อความ',()=>overlay.remove()),h('div',{class:'quote'},snippetOf(m)),...items));
  document.body.append(overlay);
}
// "บันทึกที่อยู่จัดส่ง" / "บันทึกแทรคกิ้ง" from a chat message, same server rules as the order's จัดส่ง card
// (inbox_update_order_shipping, migration 038). Tracking saves the message's first link, else the whole text.
const TRACK_MAX=1000;
async function saveShipFromMsg(chat,text,tracking){
  const field=tracking?'เลขพัสดุ':'ที่อยู่จัดส่ง';
  const body=h('div',{class:'ordersbody'},h('div',{class:'meta'},'กำลังโหลดออเดอร์ของแชท…'));
  const sheet=h('div',{class:'sheet tall'},sheetHead(tracking?'บันทึกแทรคกิ้ง':'บันทึกที่อยู่จัดส่ง',()=>ov.remove()),h('div',{class:'meta'},'จากข้อความลูกค้า แก้ไขก่อนบันทึกได้'),body);
  const ov=h('div',{class:'overlay',onclick:ev=>{if(ev.target===ov)ov.remove()}},sheet);
  document.body.append(ov);
  let orders;
  try{
    const closed=tracking?['cancelled']:['cancelled','shipped','done'];
    orders=(await rpc('inbox_linked_orders',{p_conversation:chat})).filter(o=>!closed.includes(o.status));
  }catch(e){body.replaceChildren(h('div',{class:'note err'},'โหลดออเดอร์ของแชทไม่สำเร็จ: '+e.message));return}
  if(!orders.length){body.replaceChildren(h('div',{class:'note'},tracking?'แชทนี้ยังไม่มีออเดอร์ที่ใช้งาน สร้างหรือเชื่อมออเดอร์ก่อน แล้วค่อยบันทึกเลขพัสดุ':'แชทนี้ยังไม่มีออเดอร์ที่ยังไม่จัดส่ง สร้างหรือเชื่อมออเดอร์ก่อน แล้วค่อยบันทึกที่อยู่'));return}
  const pick=h('select',null,...orders.map(o=>h('option',{value:o.id},o.order_no+' • '+(STATUS[o.status]||o.status))));
  const val=h('textarea',{rows:tracking?2:4,placeholder:tracking?'เลขพัสดุหรือลิงก์ติดตามพัสดุ':'ที่อยู่ผู้รับ'});
  val.value=tracking?((text.match(/https?:\/\/[^\s]+/i)||[])[0]||text.trim()):text;
  const save2cust=h('input',{type:'checkbox',checked:true});
  const old=h('div',{class:'meta',style:'overflow-wrap:anywhere'}),err=h('div',{class:'note err',style:'display:none'});
  const go=h('button',{type:'button',class:'go'},tracking?'บันทึกเลขพัสดุ':'บันทึกที่อยู่'),cancel=h('button',{type:'button',onclick:()=>ov.remove()},'ยกเลิก');
  let info=null;
  const check=()=>{const v=val.value.trim();go.disabled=!info||!v||(tracking&&v.length>TRACK_MAX);
    if(tracking&&v.length>TRACK_MAX){err.style.display='';err.textContent='ยาว '+v.length+' ตัวอักษร ระบบรับได้ไม่เกิน '+TRACK_MAX+' ตัว กรุณาตัดให้สั้นลง'}else if(err.dataset.kind!=='save')err.style.display='none'};
  async function load(){
    info=null;check();old.textContent='';
    try{info=await rpc('inbox_order_shipping',{p_order:pick.value});
      const was=tracking?info.tracking_no:info.shipping_address;old.textContent=was?field+'เดิมจะถูกแทนที่: '+was:''}
    catch(e){err.dataset.kind='save';err.style.display='';err.textContent=e.message}
    check();
  }
  pick.onchange=load;val.oninput=check;
  go.onclick=async()=>{
    if(!info)return;const v=val.value.trim();go.disabled=cancel.disabled=true;err.style.display='none';
    try{
      await rpc('inbox_update_order_shipping',{p_order:info.order_id,p_expected_method:info.shipping_method,p_method:null,p_fee:null,
        p_address:tracking?null:v,p_save_address:!tracking&&save2cust.checked,p_tracking:tracking?v:null,p_note:null});
      ov.remove();toast('บันทึก'+field+'ของ '+info.order_no+' แล้ว');
    }catch(e){err.dataset.kind='save';err.style.display='';err.textContent='บันทึกไม่สำเร็จ: '+e.message;go.disabled=cancel.disabled=false;check()}
  };
  body.replaceChildren(
    orders.length>1?h('label',{class:'fld'},h('span',null,'ออเดอร์'),pick):h('div',{class:'meta'},'ออเดอร์ '+orders[0].order_no+' • '+(STATUS[orders[0].status]||orders[0].status)),
    old,h('label',{class:'fld'},h('span',null,field),val),
    tracking?null:h('label',{class:'chk'},save2cust,'บันทึกเป็นที่อยู่ตั้งต้นของลูกค้าด้วย'),
    err,h('div',{class:'actions'},cancel,go));
  load();
}
function snippetOf(m){return m.kind==='line_failed'?'❔ ไม่ทราบผล':m.kind==='image'||m.kind==='line_image'?'📷 รูปภาพ':m.kind==='location'?'📍 '+((m.location&&(m.location.title||m.location.address))||'ตำแหน่ง'):m.kind==='sticker'?'สติกเกอร์':(m.body||'').replace(/\s+/g,' ').slice(0,80)}
function setReply(m){
  if(sendBlock()){toast(sendBlock());return}
  S.chat.replyTo={id:m.id,snippet:snippetOf(m)};drawReplyBar();S.chat.els.ta.focus();
}
function drawReplyBar(){
  const e=S.chat&&S.chat.els;if(!e)return;
  const r=S.chat.replyTo;
  if(e.replybar){e.replybar.remove();e.replybar=null}
  if(!r)return;
  e.replybar=h('div',{class:'replybar'},h('span',null,'↩ ตอบ: '+r.snippet),closeBtn(()=>{S.chat.replyTo=null;drawReplyBar()}));
  e.comp.before(e.replybar);
}
// ---- quick texts (shop's and mine): tap one to put it in the message box
async function openQuick(){
  const body=h('div',{class:'ordersbody'},h('div',{class:'empty'},'กำลังโหลด…'));
  const overlay=h('div',{class:'overlay',onclick:ev=>{if(ev.target===overlay)overlay.remove()}},h('div',{class:'sheet tall'},sheetHead('ข้อความด่วน',()=>overlay.remove()),body));
  document.body.append(overlay);
  try{
    const q=await rpc('inbox_quick_texts',{});
    const pick=t=>{const ta=S.chat&&S.chat.els&&S.chat.els.ta;if(ta){ta.value=(ta.value?ta.value+'\n':'')+t.body;ta.dispatchEvent(new Event('input'));ta.focus()}overlay.remove()};
    const group=(title,list)=>list&&list.length?[h('div',{class:'sub'},title),...list.map(t=>h('button',{type:'button',class:'menuitem',onclick:()=>pick(t)},h('div',null,t.label),h('div',{class:'qbody'},t.body)))]:[];
    const nodes=[...group('ของฉัน',q.mine),...group('ของร้าน',q.shop)];
    body.replaceChildren(...(nodes.length?nodes:[h('div',{class:'empty'},'ยังไม่มีข้อความด่วน (ตั้งค่าได้ในแอป Mac)')]));
  }catch(e){body.replaceChildren(h('div',{class:'empty'},e.message))}
}

// ---- sending (always confirmed first)
function askSend(){
  const ch=S.chat,id=ch.id,e=ch.els,body=e.ta.value.trim(),c=conv(id);
  if(!body||sendBlock()||S.sending)return;
  e.ta.blur();
  const requestID=uuid(),reply=ch.replyTo;
  const go=h('button',{type:'button',class:'go'},'ส่ง'),cancel=h('button',{type:'button'},'ยกเลิก');
  const overlay=h('div',{class:'overlay'},h('div',{class:'sheet'},
    h('h2',null,'ส่งถึง '+(c.customer||'ลูกค้า')+' ทาง LINE?'),reply?h('div',{class:'quote'},'↩ ตอบ: '+reply.snippet):null,h('div',{class:'text'},body),h('div',{class:'actions'},cancel,go)));
  cancel.onclick=()=>overlay.remove();
  go.onclick=()=>{if(S.sending||S.open!==id)return;go.disabled=true;overlay.remove();sendText(ch,id,body,requestID,reply)};
  document.body.append(overlay);
}
// Shown in the chat at once as "กำลังส่ง…". The admin may leave the chat meanwhile: the result only ever touches
// the chat the text was written in. When it fails the text goes back to that chat's message box.
async function sendText(ch,id,body,requestID,reply){
  const p={key:requestID,chat:id,body,sent:false,seq:Math.max(maxSeq(ch.messages),ch.checked||0)};
  const here=()=>S.chat&&S.chat.id===id&&S.chat.els?S.chat:null;
  const setText=(c,v)=>{const ta=c.els.ta;ta.value=v;ta.style.height='auto';if(v)ta.style.height=Math.min(ta.scrollHeight,120)+'px'};
  S.pending=p;S.sending=true;saveDraft(id,body);
  setText(ch,'');ch.err='';ch.replyTo=null;drawReplyBar();refreshSend();
  if(!ch.loading)drawMessages(true);
  try{
    await doSend(id,body,requestID,null,reply&&reply.id);
    p.sent=true;if(loadDraft(id)===body)saveDraft(id,'');
    const c=here();
    if(c&&!c.loading){drawMessages(true);if(c.fetching)await c.fetching;if(S.chat===c)await fetchNew()}
    else if(!c)toast('ส่งแล้ว');
    if(S.pending===p&&(!here()||pendingArrived(p,here())))S.pending=null;
  }catch(err){
    if(S.pending===p)S.pending=null;
    if(!S.session)return;
    const quota=err.status===429&&/โควต้า/.test(err.message||''),unknown=err.status===0||err.status>=500;
    if(quota)S.quotaFull=true;
    const c=here(),typed=c?c.els.ta.value:loadDraft(id),text=typed&&typed!==body?body+'\n'+typed:body;
    saveDraft(id,text);
    if(c){setText(c,text);if(!c.replyTo&&reply){c.replyTo=reply;drawReplyBar()}if(!c.loading)drawMessages(false)}
    noteChat(unknown?'ไม่ทราบผลการส่ง ('+(err.message||'')+') ตรวจใน LINE OA ก่อนส่งซ้ำ — ข้อความยังอยู่ในช่องพิมพ์':'ส่งไม่สำเร็จ: '+(err.message||'ลองอีกครั้ง')+' — ข้อความยังอยู่ในช่องพิมพ์',id);
  }finally{S.sending=false;refreshSend()}
  poll();
}
async function doSend(id,body,requestID,mediaID,replyTo){
  const attempt=v=>api('/v1/send-line',Object.assign({id,version:v,requestID,mobile:true},mediaID?{mediaID}:Object.assign({body},replyTo?{replyTo}:{})));
  // No answer from LINE (timeout, 5xx, rate limit): the same request ID again at once, before the customer is
  // likely to have written. LINE never delivers one request twice, so it is either recorded as sent or sent now.
  const unknown=e=>e.status===0||e.status>=500||(e.status===429&&!/โควต้า/.test(e.message||''));
  for(const wait of [6000,15000,0]){
    try{
      try{return await attempt(conv(id).version)}
      catch(e){
        if(e.status!==409)throw e;
        await poll(true);const n=conv(id);
        if(!n||(n.owner&&n.owner!==S.session.id))throw new ApiError(409,'แชทเปลี่ยนไป กรุณาลองใหม่');
        return await attempt(n.version);
      }
    }catch(e){
      if(!wait||!unknown(e))throw e;
      await new Promise(r=>setTimeout(r,wait));
    }
  }
}



// ---- sending a picture (always previewed and confirmed first)
async function shrink(file){
  let bmp;try{bmp=await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){throw new Error('เปิดรูปนี้ไม่ได้ ลองรูปแบบ JPEG หรือ PNG')}
  let max=1600,q=0.82;
  for(let i=0;i<8;i++){
    const k=Math.min(1,max/Math.max(bmp.width,bmp.height));
    const c=document.createElement('canvas');c.width=Math.round(bmp.width*k);c.height=Math.round(bmp.height*k);
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(bmp,0,0,c.width,c.height);
    const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
    if(blob&&blob.size<=800000)return blob;
    max=Math.round(max*0.8);q=Math.max(0.6,q-0.05);
  }
  throw new Error('รูปใหญ่เกินไป ลองรูปอื่น');
}
function blobB64(blob){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=()=>rej(new Error('อ่านรูปไม่ได้'));r.readAsDataURL(blob)})}
// ---- sending files (LINE chats): uploaded once, then sent as a link message, like the Mac app
const FILE_EXTS=['pdf','png','jpg','jpeg','gif','webp','heic','txt','csv','doc','docx','xls','xlsx','ppt','pptx','zip','rar','ai','eps','psd','svg','mp4','mov'];
const FILE_MAX=10*1024*1024,MAX_FILES=10;
function fileSize(n){return n<1e6?Math.max(1,Math.round(n/1e3))+' KB':(n/1e6).toFixed(1)+' MB'}
function askSendFiles(files){
  const c=conv(S.open);if(!c||S.sending)return;
  if(sendBlock()){toast(sendBlock());return}
  const problems=[],items=[];
  for(const f of files){
    const ext=(f.name.split('.').pop()||'').toLowerCase();
    if(items.length>=MAX_FILES){problems.push('ส่งได้ครั้งละไม่เกิน '+MAX_FILES+' ไฟล์');break}
    if(!FILE_EXTS.includes(ext))problems.push(f.name+': ไฟล์ชนิดนี้ส่งไม่ได้');
    else if(f.size>FILE_MAX)problems.push(f.name+': ใหญ่เกิน 10 MB');
    else if(!f.size)problems.push(f.name+': ไฟล์ว่าง');
    else items.push({file:f,requestID:uuid(),body:null,sent:false});
  }
  if(!items.length){noteChat(problems.join(' · ')||'ไม่มีไฟล์ที่ส่งได้');return}
  const id=S.open;
  const go=h('button',{type:'button',class:'go'}),cancel=h('button',{type:'button'},'ยกเลิก');
  const list=h('div',{class:'filelist'}),status=h('div',{class:'meta'});
  const draw=()=>{
    const left=items.filter(i=>!i.sent).length;
    go.textContent=left<items.length?'ส่งที่เหลือ '+left+' ไฟล์':'ส่ง '+items.length+' ไฟล์';
    list.replaceChildren(...items.map(i=>h('div',{class:'filerow'+(i.sent?' sent':'')},h('span',{class:'fname'},'📎 '+i.file.name),h('span',{class:'fsize'},i.sent?'ส่งแล้ว ✓':fileSize(i.file.size)))));
  };
  status.textContent='ลูกค้าได้ลิงก์เปิดไฟล์ ใช้ได้ 30 วัน (นับโควต้า LINE ไฟล์ละ 1 ข้อความ)'+(problems.length?' · '+problems.join(' · '):'');
  const overlay=h('div',{class:'overlay'},h('div',{class:'sheet'},h('h2',null,'ส่งไฟล์ถึง '+(c.customer||'ลูกค้า')+' ทาง LINE?'),list,status,h('div',{class:'actions'},cancel,go)));
  cancel.onclick=()=>overlay.remove();
  go.onclick=async()=>{
    go.disabled=cancel.disabled=true;S.sending=true;draw();
    try{
      for(const [k,i] of items.entries()){
        if(i.sent)continue;
        status.textContent='กำลังส่ง '+(k+1)+' / '+items.length+' …';
        if(!i.body){
          const up=await api('/v1/line-file',{id,name:i.file.name,file:await blobB64(i.file)});
          i.body='📎 '+up.name+' ('+fileSize(up.size)+')\nเปิดไฟล์: '+up.url+'\nลิงก์ใช้ได้ '+up.days+' วัน';
        }
        await doSend(id,i.body,i.requestID);
        i.sent=true;draw();await poll(true);
      }
      overlay.remove();toast('ส่งไฟล์แล้ว '+items.length+' ไฟล์');if(S.chat)fetchNew();
    }catch(err){
      if(err.status===429&&/โควต้า/.test(err.message||''))S.quotaFull=true;
      status.textContent='ส่งไม่สำเร็จ: '+(err.message||'ลองอีกครั้ง')+' — กดส่งอีกครั้งเพื่อส่งไฟล์ที่เหลือ (ไฟล์ที่ส่งแล้วจะไม่ส่งซ้ำ)';
      go.disabled=cancel.disabled=false;draw();
    }finally{S.sending=false;if(S.chat)refreshSend()}
  };
  draw();document.body.append(overlay);
}
async function askSendImage(file,ready,after){
  const c=conv(S.open);if(!c||sendBlock()||S.sending)return;
  let blob;try{blob=ready?file:await shrink(file)}catch(e){noteChat(e.message);return}
  const url=URL.createObjectURL(blob),id=S.open,requestID=uuid();
  const go=h('button',{type:'button',class:'go'},'ส่ง'),cancel=h('button',{type:'button'},'ยกเลิก');
  const close=()=>{URL.revokeObjectURL(url);overlay.remove()};
  const overlay=h('div',{class:'overlay'},h('div',{class:'sheet'},h('h2',null,'ส่งรูปนี้ถึง '+(c.customer||'ลูกค้า')+' ทาง LINE?'),
    h('img',{class:'pic',src:url,alt:'รูปที่จะส่ง',style:'align-self:center'}),h('div',{class:'actions'},cancel,go)));
  cancel.onclick=close;
  go.onclick=async()=>{
    go.disabled=cancel.disabled=true;S.sending=true;
    try{
      const cur=conv(id);
      const up=await api('/v1/line-image',{id,version:cur.version,image:await blobB64(blob),mobile:true});
      await doSend(id,null,requestID,up.mediaID);
      close();toast('ส่งรูปแล้ว');if(after)after();await poll(true);if(S.chat)fetchNew();
    }catch(err){close();noteChat('ส่งรูปไม่สำเร็จ: '+(err.message||'ลองอีกครั้ง'),id)}
    finally{S.sending=false;refreshSend()}
  };
  document.body.append(overlay);
}

// Several pictures from the phone: one confirmation, then sent one by one in order.
// Each picture keeps its request id, so "send the rest" never sends one twice.
const MAX_PICS=10;
async function askSendImages(files){
  if(files.length===1)return askSendImage(files[0]);
  const c=conv(S.open);if(!c||S.sending)return;
  if(sendBlock()){toast(sendBlock());return}
  const extra=files.length>MAX_PICS?files.length-MAX_PICS:0;files=files.slice(0,MAX_PICS);
  const id=S.open,pics=[];
  for(const f of files){try{const blob=await shrink(f);pics.push({blob,url:URL.createObjectURL(blob),requestID:uuid(),sent:false})}catch(e){}}
  if(!pics.length){noteChat('เปิดรูปที่เลือกไม่ได้ ลองรูปแบบ JPEG หรือ PNG');return}
  const skipped=files.length-pics.length;
  const go=h('button',{type:'button',class:'go'}),cancel=h('button',{type:'button'},'ยกเลิก');
  const status=h('div',{class:'meta'});
  const strip=h('div',{class:'pstrip'});
  const title=h('h2');
  const draw=()=>{
    const left=pics.filter(p=>!p.sent);
    title.textContent='ส่งรูป '+pics.length+' รูปถึง '+(c.customer||'ลูกค้า')+' ทาง LINE?';
    go.textContent=left.length<pics.length?'ส่งที่เหลือ '+left.length+' รูป':'ส่ง '+pics.length+' รูป';
    strip.replaceChildren(...pics.map((p,k)=>h('div',{class:'pcell'+(p.sent?' sent':'')},h('img',{src:p.url,alt:'รูปที่ '+(k+1)}),
      p.sent?h('span',{class:'pdone','aria-label':'ส่งแล้ว'},'✓'):
      pics.length>1&&!S.sending&&!pics.some(q=>q.sent)?h('button',{type:'button',class:'prm','aria-label':'เอารูปที่ '+(k+1)+' ออก',onclick:()=>{URL.revokeObjectURL(p.url);pics.splice(k,1);draw()}},'×'):null)));
  };
  status.textContent='ส่งเป็นรูปแยกกัน '+pics.length+' ข้อความ (นับโควต้า LINE '+pics.length+' ข้อความ)'+
    (extra?' · ส่งได้ครั้งละไม่เกิน '+MAX_PICS+' รูป ไม่ได้ใส่อีก '+extra+' รูป':'')+(skipped?' · เปิดไม่ได้ '+skipped+' รูป':'');
  const close=()=>{pics.forEach(p=>URL.revokeObjectURL(p.url));overlay.remove()};
  const overlay=h('div',{class:'overlay'},h('div',{class:'sheet'},title,strip,status,h('div',{class:'actions'},cancel,go)));
  cancel.onclick=close;
  go.onclick=async()=>{
    go.disabled=cancel.disabled=true;S.sending=true;draw();
    try{
      for(const [k,p] of pics.entries()){
        if(p.sent)continue;
        status.textContent='กำลังส่ง '+(k+1)+' / '+pics.length+' …';
        const cur=conv(id);if(!cur)throw new Error('ไม่พบแชทนี้แล้ว');
        if(!p.mediaID){
          const image=await blobB64(p.blob),up=v=>api('/v1/line-image',{id,version:v,image,mobile:true});
          try{p.mediaID=(await up(cur.version)).mediaID}
          catch(e){if(e.status!==409)throw e;await poll(true);const n=conv(id);if(!n)throw e;p.mediaID=(await up(n.version)).mediaID}
        }
        await doSend(id,null,p.requestID,p.mediaID);
        p.sent=true;draw();
        await poll(true);
      }
      close();toast('ส่งรูปแล้ว '+pics.length+' รูป');if(S.chat)fetchNew();
    }catch(err){
      if(err.status===429&&/โควต้า/.test(err.message||''))S.quotaFull=true;
      const n=pics.filter(p=>p.sent).length;
      status.textContent=(n?'ส่งไปแล้ว '+n+' รูป แล้วหยุด: ':'ส่งไม่สำเร็จ: ')+(err.message||'');
      cancel.disabled=false;cancel.textContent='ปิด';go.disabled=!!sendBlock();draw();
      if(n&&S.chat)fetchNew();
    }finally{S.sending=false;refreshSend()}
  };
  draw();document.body.append(overlay);
}

// ---- summary picture with the PromptPay QR (same layout as the Mac app; fonts come from the server after sign-in)
let fontsReady=null;
function loadFonts(){
  if(fontsReady)return fontsReady;
  const get=name=>authed(async()=>{const r=await fetch(API+'/v1/asset?name='+name,{headers:{Authorization:'Bearer '+S.session.token},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw new ApiError(r.status,'โหลดฟอนต์ไม่ได้');return r.arrayBuffer()});
  fontsReady=Promise.all([get('font-regular'),get('font-bold'),get('logo')]).then(async([reg,bold,logo])=>{
    const a=new FontFace('FCMinimal',reg),b=new FontFace('FCMinimalBold',bold);
    await Promise.all([a.load(),b.load()]);document.fonts.add(a);document.fonts.add(b);
    const img=new Image();const url=URL.createObjectURL(new Blob([logo],{type:'image/png'}));
    await new Promise((res,rej)=>{img.onload=res;img.onerror=()=>rej(new Error('โหลดโลโก้ไม่ได้'));img.src=url});
    return {logo:img};
  }).catch(e=>{fontsReady=null;throw e});
  return fontsReady;
}
const fillT=(t,v)=>Object.keys(v).reduce((a,k)=>a.split('{'+k+'}').join(v[k]),t);
const money2=n=>Number(n||0).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2});
// Customer-facing baht: whole baht without decimals, otherwise with satang (a 5% discount can be 50.50), as the Mac app.
const money0=n=>{const s=Math.round(Number(n||0)*100);return s%100===0?(s/100).toLocaleString('en-US'):(s/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})};
function thaiLines(ctx,text,maxW){
  const out=[];
  for(const para of String(text).split('\n')){
    if(!para){out.push('');continue}
    const seg=typeof Intl!=='undefined'&&Intl.Segmenter?[...new Intl.Segmenter('th',{granularity:'word'}).segment(para)].map(x=>x.segment):[...para];
    let line='';
    for(const w of seg){
      if(ctx.measureText(line+w).width<=maxW||!line.trim()){line+=w}
      else{out.push(line.trimEnd());line=w.trimStart()}
    }
    out.push(line.trimEnd());
  }
  return out;
}
async function makeSummary(o,btn){
  btn.disabled=true;const old=btn.textContent;btn.textContent='กำลังสร้างรูป…';
  try{
    const [res,doc,tpl]=await Promise.all([loadFonts(),rpc('inbox_order_document',{p_order:o.id}),rpc('inbox_price_summary_settings',{})]);
    const blob=await drawSummary(res,doc,tpl,o);
    document.querySelector('.overlay')?.remove();
    await askSendImage(blob,true);
  }catch(e){btn.disabled=false;btn.textContent=old;toast(e.message||'สร้างรูปไม่ได้')}
}
function planned(v){if(!v||String(v).length<10)return 'รอยืนยัน';const p=String(v).slice(0,10).split('-');return p[2]+'/'+p[1]+'/'+p[0]}
async function drawSummary(res,doc,tpl,linked){
  const {shop,order}=doc;
  const WINE='#742923',CREAM='#fffaee',GRAY='#736b66',W=400,PAD=20,GAP=12,INNER=14,SCALE=2.7;
  const due=order.payment_status==='paid'?0:order.payment_status==='deposit'?Math.max(0,order.total-(order.deposit_amount||0)):order.total;
  // shipping / delivery / payment texts from the shop's templates
  const fee=money0(order.shipping_fee);
  const shipLabel={ems:'EMS',grab_normal:'Grab',grab_from_customer:'Grab (ลูกค้าเรียก)',pickup:'รับที่ร้าน'}[order.shipping_method]||'รอคอนเฟิร์ม';
  const shipText=fillT((tpl.shipping&&tpl.shipping[order.shipping_method])||shipLabel,{'ค่าส่ง':fee});
  const delivery=planned(linked.ship_by_planned);
  const vals={'จัดส่ง':'','ค่าส่ง':fee,'ยอดรวม':money0(order.total),'วันส่งงาน':delivery,'เลขออเดอร์':order.order_no,'รายการ':'','ส่วนลด':''};
  const after=(tpl.with_payment||'').split('{สรุปรายการ}').slice(1).join('');
  const payment=fillT(after,vals).trim();
  const paras=payment.split('\n\n');
  const account=(paras[0]||'').trim(),afterText=paras.slice(1).join('\n\n').trim();
  let qr=null;
  if(due>0&&shop.promptpay_payload){const pl=QR.promptPayPayload(shop.promptpay_payload,due);if(pl)qr=QR.encode(pl)}
  await Promise.all([document.fonts.load('10px FCMinimal','สรุป'),document.fonts.load('bold 10px FCMinimalBold','สรุป')]);
  const cv=document.createElement('canvas'),ctx=cv.getContext('2d');
  const F=(size,bold)=>(bold?'bold ':'')+(size*(size>30?1.5:1.25))+'px '+(bold?'FCMinimalBold':'FCMinimal')+',system-ui,sans-serif';
  const innerW=W-2*PAD-2*INNER;
  const EMO=/\p{Extended_Pictographic}/u;
  const lineH=(l,base)=>EMO.test(l)?base+5:base;
  const sumH=(ls,base)=>ls.reduce((n,l)=>n+lineH(l,base),0);
  // pass 1 measures, pass 2 draws: the same function with draw=false/true
  function layout(draw){
    let y=PAD;
    const text=(t,x,yy,size,bold,color,align)=>{ctx.font=F(size,bold);ctx.fillStyle=color;ctx.textAlign='left';ctx.textBaseline='alphabetic';
      const w=align?ctx.measureText(t).width:0;ctx.fillText(t,align==='right'?x-w:align==='center'?x-w/2:x,yy)};
    const card=(h)=>{if(draw){ctx.fillStyle='#fff';ctx.beginPath();ctx.roundRect(PAD,y,W-2*PAD,h,12);ctx.fill()}};
    // header
    const logo=res.logo,lw=92,lh=lw*logo.height/logo.width;
    const customer=order.customer_display?'คุณ'+order.customer_display.replace(/คุณ/g,''):'';
    const headH=Math.max(lh,customer?52:40);
    if(draw){text('สรุปรายการ',PAD,y+22,20,true,WINE);text('ออเดอร์ '+order.order_no,PAD,y+38,9,false,GRAY);if(customer)text(customer,PAD,y+52,9,false,GRAY);
      ctx.drawImage(logo,W-PAD-lw,y+(headH-lh)/2,lw,lh)}
    y+=Math.max(headH,56)+GAP;
    // items
    const rowsH=[];let h1=INNER*2;
    for(const it of order.items){ctx.font=F(8.5,false);const sub=it.quantity+' ชิ้น × '+money2(it.unit_price)+' บาท'+(it.note?' • '+it.note:'');
      const subL=thaiLines(ctx,sub,innerW-70);ctx.font=F(10,true);const nameL=thaiLines(ctx,it.product+(it.size?' '+it.size:''),innerW-70);
      const hh=nameL.length*14+subL.length*12+7;rowsH.push({it,nameL,subL,hh});h1+=hh}
    const extra=[];
    if(order.shipping_fee>0)extra.push(['ค่าส่ง '+(shipLabel==='รอคอนเฟิร์ม'?'':shipLabel),money2(order.shipping_fee),false]);
    if(order.rush_fee>0)extra.push(['ค่างานเร่ง',money2(order.rush_fee),false]);
    if(order.discount_amount>0)extra.push(['ส่วนลด','−'+money2(order.discount_amount),false]);
    extra.push(['ยอดรวม',money2(order.total)+' บาท',true]);
    if(order.payment_status==='deposit'){extra.push(['ชำระมัดจำแล้ว','−'+money2(order.deposit_amount||0),false]);extra.push(['ยอดที่ต้องโอน',money2(due)+' บาท',true])}
    h1+=9+extra.reduce((n,e)=>n+(e[2]?19:15),0);
    card(h1);
    if(draw){let yy=y+INNER;
      for(const r of rowsH){let ly=yy+11;ctx.font=F(10,true);
        r.nameL.forEach(l=>{text(l,PAD+INNER,ly,10,true,'#000');ly+=14});
        r.subL.forEach(l=>{text(l,PAD+INNER,ly-1,8.5,false,GRAY);ly+=12});
        text(money2(r.it.line_total),W-PAD-INNER,yy+11,10,false,'#000','right');yy+=r.hh}
      ctx.strokeStyle='#ddd';ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(PAD+INNER,yy+1);ctx.lineTo(W-PAD-INNER,yy+1);ctx.stroke();yy+=9;
      for(const [l,v,b] of extra){text(l,PAD+INNER,yy+(b?12:10),b?11:9.5,b,b?WINE:GRAY);text(v,W-PAD-INNER,yy+(b?12:10),b?13:9.5,b,b?WINE:'#000','right');yy+=b?19:15}}
    y+=h1+GAP;
    // shipping box
    const sh=[ '🚚 วิธีจัดส่งงาน : '+shipText,'🗓️ ส่งงาน : '+delivery ];
    ctx.font=F(10,false);const shL=sh.flatMap(t=>thaiLines(ctx,t,innerW));
    const h2=INNER*2+sumH(shL,14)-2;card(h2);
    if(draw){let ly=y+INNER;shL.forEach(l=>{ly+=lineH(l,14);text(l,PAD+INNER,ly-(EMO.test(l)?5:3),10,false,'#000')})}
    y+=h2+GAP;
    // payment box
    if(due>0&&qr){
      const qrSize=150,left=innerW-qrSize-12;
      ctx.font=F(16,false);const accL=thaiLines(ctx,account,left);const nm=shop.promptpay_name||'';
      const parts=accL.map(l=>({t:l,size:16,color:'#000',h:lineH(l,21)}));
      if(nm)parts.push({t:nm,size:13,color:GRAY,h:22,gap:4});
      parts.push({t:'รับเงินได้จากทุกธนาคาร',size:11.5,color:GRAY,h:17,gap:6});
      const leftH=parts.reduce((n,q)=>n+q.h+(q.gap||0),0),rightH=14+4+qrSize+4+20,contentH=Math.max(leftH,rightH);
      const h3=INNER*2+contentH;card(h3);
      if(draw){let ly=y+INNER+(contentH-leftH)/2;
        for(const q of parts){ly+=(q.gap||0)+q.h;text(q.t,PAD+INNER,ly-(q.h>q.size*1.25+3?6:5),q.size,false,q.color)}
        const qx=W-PAD-INNER-qrSize,top=y+INNER+(contentH-rightH)/2,qy=top+18,n=qr.length;
        text('สแกนจ่าย',qx+qrSize/2,top+10,9,true,WINE,'center');
        ctx.fillStyle='#fff';ctx.fillRect(qx,qy,qrSize,qrSize);ctx.fillStyle='#000';
        const mod=qrSize/(n+8);for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr[r][c])ctx.fillRect(qx+(c+4)*mod,qy+(r+4)*mod,mod+.4,mod+.4);
        text(money2(due)+' บาท',qx+qrSize/2,qy+qrSize+17,14,true,'#000','center')}
      y+=h3+GAP;
    }else if(due<=0){
      const h3=INNER*2-2;card(h3+8);if(draw)text('✓ ชำระครบแล้ว ขอบคุณค่ะ',W/2,y+INNER+8,11,true,'#2e7d32','center');y+=h3+8+GAP;
    }
    if(due>0){
      if(afterText){ctx.font=F(9.5,false);const l=thaiLines(ctx,afterText,innerW);const h4=INNER*2+sumH(l,13);card(h4);
        if(draw){let ly=y+INNER;l.forEach(t=>{ly+=lineH(t,13);text(t,PAD+INNER,ly-(EMO.test(t)?5:3),9.5,false,'#000')})}y+=h4+GAP}
      else if(!payment){ctx.font=F(8.5,false);const l=thaiLines(ctx,'หลังโอนแล้ว รบกวนส่งสลิปพร้อมชื่อผู้รับ เบอร์โทรศัพท์ และที่อยู่จัดส่งค่ะ',innerW);
        if(draw)l.forEach((t,i)=>text(t,W/2,y+10+i*12,8.5,false,GRAY,'center'));y+=l.length*12+GAP}
    }
    return y-GAP+PAD;
  }
  cv.width=Math.round(W*SCALE);cv.height=10;ctx.setTransform(SCALE,0,0,SCALE,0,0);
  const H=Math.ceil(layout(false));
  cv.width=Math.round(W*SCALE);cv.height=Math.round(H*SCALE);ctx.setTransform(SCALE,0,0,SCALE,0,0);
  ctx.fillStyle=CREAM;ctx.fillRect(0,0,W,H);layout(true);
  for(const q of [0.9,0.82,0.74]){const b=await new Promise(r=>cv.toBlob(r,'image/jpeg',q));if(b&&b.size<=800000)return b}
  throw new Error('รูปใหญ่เกินไป');
}

// ---- chat controls: shift, claim, release, hand off, action flag, pin (same rules as the Mac app)
async function toggleShift(){
  try{await api('/v1/shift',{onDuty:!onDuty()});await poll(true);toast(onDuty()?'เข้าเวรแล้ว':'ออกเวรแล้ว')}
  catch(e){toast(e.message)}
}
function openChatMenu(){
  const id=S.open;
  const overlay=h('div',{class:'overlay',onclick:ev=>{if(ev.target===overlay)overlay.remove()}});
  const sheet=h('div',{class:'sheet tall'});overlay.append(sheet);document.body.append(overlay);
  const run=async(fn,done)=>{try{await fn();await poll(true);if(done)toast(done);draw()}catch(e){toast(e.message)}};
  // Who this chat belongs to (migration 122): loaded once, shown as a row that opens the customer sheet.
  let cust;const loadCust=()=>rpc('inbox_chat_customer_card',{p_conversation:id}).then(d=>{cust=d.customer;draw()},()=>{cust=false;draw()});
  function draw(){
    const c=conv(id);if(!c){overlay.remove();return}
    const mine=c.owner===S.session.id,isOwnerRole=S.session.role==='owner';
    const ownerName=c.owner?adminName(c.owner):'ว่าง (คิวกลาง)';
    const btn=(t,fn,cls)=>h('button',{type:'button',class:'menuitem '+(cls||''),onclick:fn},t);
    const items=[sheetHead(c.customer||'แชท',()=>overlay.remove()),
      h('div',{class:'kv'},h('span',null,'ผู้ดูแล'),h('b',null,ownerName)),
      h('button',{type:'button',class:'menuitem custlink',onclick:()=>openChatCustomer(id,c=>{cust=c;draw()})},
        h('span',null,'ลูกค้า'),h('b',null,cust===undefined?'กำลังโหลด…':cust?cust.display_name:cust===null?'ยังไม่ผูกลูกค้า':'โหลดไม่สำเร็จ'),h('span',{class:'chev'},'›')),
      h('div',{class:'kv'},h('span',null,'เวรของคุณ'),h('b',null,onDuty()?'เข้าเวรอยู่':'ไม่ได้เข้าเวร'))];
    if(!c.owner)items.push(btn('รับแชทนี้',()=>{
      if(!onDuty()&&!confirm('ต้องเข้าเวรก่อนรับแชท เข้าเวรและรับแชทนี้เลยไหม?'))return;
      run(async()=>{if(!onDuty())await api('/v1/shift',{onDuty:true});await api('/v1/claim',{id})},'รับแชทแล้ว')}));
    if(c.owner&&(mine||isOwnerRole))items.push(btn('ปล่อยแชท (คืนเข้าคิวกลาง)',()=>run(()=>api('/v1/release',{id}),'ปล่อยแชทแล้ว')));
    if(c.owner&&(mine||isOwnerRole)||(!c.owner&&false)){
      const others=(S.state.admins||[]).filter(a=>a.active&&a.on_duty&&a.id!==S.session.id);
      items.push(h('div',{class:'sub'},'ส่งต่อให้'));
      if(!others.length)items.push(h('div',{class:'empty small'},'ไม่มีแอดมินคนอื่นที่เข้าเวรอยู่'));
      others.forEach(a=>items.push(btn(a.name,()=>run(()=>api('/v1/handoff',{id,owner:a.id}),'ส่งต่อให้ '+a.name+' แล้ว'))));
    }
    items.push(btn(c.action_required?'⚑ ยกเลิกธง "ต้องดำเนินการ"':'⚑ ติดธง "ต้องดำเนินการ"',()=>run(()=>api('/v1/action-required',{id,required:!c.action_required,version:c.action_version||1}))));
    if(Array.isArray(S.state.pinnedConversationIDs))items.push(btn(isPinned(c)?'📌 เลิกปักหมุด':'📌 ปักหมุดแชทนี้',()=>run(()=>rpc('inbox_set_chat_pin',{p_id:id,p_pinned:!isPinned(c)}))));
    if(c.line_chat_url&&/^https:\/\/chat\.line\.biz\//.test(c.line_chat_url))items.push(h('a',{class:'menuitem',href:c.line_chat_url,target:'_blank',rel:'noopener noreferrer'},'เปิดแชทใน LINE Official Account'));
    sheet.replaceChildren(...items);
  }
  draw();loadCust();
}
// The customer a chat belongs to: their card, open their page, or hand the chat to another customer
// (inbox_set_chat_customer). onChange gets the new customer (or null).
function openChatCustomer(chat,onChange){
  const layer=h('div',{class:'overlay viewer filelayer'}),close=()=>layer.remove();
  const body=h('div',{class:'ordersbody full aibody'},h('div',{class:'empty'},'กำลังโหลด…'));
  layer.append(h('div',{class:'pickhead'},h('b',null,'ลูกค้าของแชทนี้'),closeBtn(close,true)),body);document.body.append(layer);
  let cust=null,hits=[],n=0,timer=null;
  const q=h('input',{type:'search',placeholder:'ค้นชื่อ · @handle · เบอร์โทร (อย่างน้อย 2 ตัวอักษร)',
    oninput:()=>{clearTimeout(timer);const my=++n;const v=q.value.trim();if(v.length<2){hits=[];drawHits();return}
      timer=setTimeout(async()=>{try{const r=await rpc('inbox_search_customers',{p_query:v});if(my===n){hits=r||[];drawHits()}}catch(e){if(my===n)toast(e.message)}},250)}});
  const hitBox=h('div',{class:'custlist'});
  function drawHits(){
    const v=q.value.trim();
    hitBox.replaceChildren(...(hits.length?hits.map(x=>h('button',{type:'button',class:'row custrowitem',disabled:cust&&x.id===cust.id,onclick:()=>pick(x)},
      h('div',{class:'cmain'},h('b',null,x.display_name),h('small',null,[CHANNEL[x.channel]||x.channel,x.phone].filter(Boolean).join(' · '))),
      h('div',{class:'cside'},h('small',null,cust&&x.id===cust.id?'ปัจจุบัน':'เลือก')))):
      [h('div',{class:'empty small'},v.length<2?'พิมพ์เพื่อค้นหาลูกค้า':'ไม่พบลูกค้า')]));
  }
  async function pick(x){
    if(!confirm('ให้แชทนี้เป็นของ "'+x.display_name+'" ใช่ไหม? ออเดอร์เดิมของลูกค้าไม่ย้าย'))return;
    try{await rpc('inbox_set_chat_customer',{p_conversation:chat,p_customer:x.id});toast('เปลี่ยนลูกค้าของแชทแล้ว');q.value='';hits=[];await load()}
    catch(e){toast(e.message)}
  }
  function draw(){
    const card=cust?h('div',{class:'ocard'},
      h('div',{class:'otop'},h('b',null,cust.display_name),cust.placeholder?h('span',{class:'wtag',style:'--c:var(--muted)'},'ทักมาเฉย ๆ'):null),
      h('div',{class:'kv'},h('span',null,'ข้อมูล'),h('b',null,custSub(cust)||'—')),
      h('div',{class:'kv'},h('span',null,'ออเดอร์'),h('b',null,cust.orders>0?cust.orders+' ออเดอร์'+(cust.open_orders>0?' ('+cust.open_orders+' ค้าง)':''):'ยังไม่เคยสั่ง')),
      h('button',{type:'button',class:'sumbtn',onclick:()=>openCustomer(cust.id,load)},'เปิดหน้าลูกค้า')):
      h('div',{class:'empty small'},'แชทนี้ยังไม่ผูกกับลูกค้า เลือกลูกค้าด้านล่าง');
    body.replaceChildren(card,
      h('div',{class:'setsub'},'เปลี่ยนลูกค้า'),
      h('div',{class:'meta',style:'display:block'},'ใช้เมื่อลูกค้าเก่าทักมาจากบัญชีใหม่ หรือระบบผูกผิดคน'),
      q,hitBox);
    drawHits();
  }
  async function load(){
    try{const d=await rpc('inbox_chat_customer_card',{p_conversation:chat});cust=d.customer||null;draw();onChange&&onChange(cust)}
    catch(e){body.replaceChildren(h('div',{class:'note err'},e.message))}
  }
  load();
}

// ---- files
async function downloadFile(m,btn){
  const old=btn.textContent;btn.disabled=true;btn.textContent='กำลังโหลด…';
  try{
    const blob=await authed(async()=>{const r=await fetch(API+'/v1/message-file?id='+encodeURIComponent(m.id),{headers:{Authorization:'Bearer '+S.session.token},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
      if(!r.ok)throw new ApiError(r.status,'ไฟล์ยังไม่พร้อมหรือเปิดไม่ได้');return r.blob()});
    fileSheet(m,blob);
  }catch(e){toast(e.message)}
  finally{btn.disabled=false;btn.textContent=old}
}
// A file never replaces the app's own page (the home-screen app has no back button): view it in a layer with a close button, or share/save it.
function fileSheet(m,blob){
  const name=m.file_name||'file',url=URL.createObjectURL(blob);
  const done=()=>{URL.revokeObjectURL(url);overlay.remove()};
  const view=h('button',{type:'button',class:'go'},'เปิดดู');
  const share=h('button',{type:'button'},'แชร์ / บันทึก');
  const overlay=h('div',{class:'overlay',onclick:ev=>{if(ev.target===overlay)done()}},h('div',{class:'sheet'},sheetHead(name,()=>done()),h('div',{class:'meta'},Math.round(blob.size/1024)+' KB'),h('div',{class:'actions'},share,view)));
  view.onclick=()=>{
    const layer=h('div',{class:'overlay viewer filelayer'},
      /^image\//.test(blob.type)?h('img',{src:url,alt:name}):h('iframe',{src:url,title:name}),
      h('div',{class:'layerclose'},closeBtn(()=>layer.remove(),true)));
    document.body.append(layer);
  };
  share.onclick=async()=>{
    try{
      const f=new File([blob],name,{type:blob.type||'application/octet-stream'});
      if(navigator.canShare&&navigator.canShare({files:[f]}))await navigator.share({files:[f],title:name});
      else{const a=h('a',{href:url,download:name});document.body.append(a);a.click();a.remove()}
    }catch(e){if(e&&e.name!=='AbortError')toast('แชร์ไม่สำเร็จ ลอง "เปิดดู"')}
  };
  document.body.append(overlay);
}
// ---- AI draft (drafted on the server from the saved case details; nothing is sent)
async function askAI(){
  const id=S.open,c=conv(id);if(!c||S.aiBusy)return;
  S.aiBusy=true;toast('กำลังร่างคำตอบ…');
  try{
    const r=await apiAI('/v1/ai/draft',{id,version:c.version},AI_MS.draft);
    if(S.open!==id){return}
    const cur=conv(id);if(!cur||cur.version!==c.version){toast('ข้อมูลแชทเปลี่ยนระหว่างร่าง ลองอีกครั้ง');return}
    const note=r.needsAdmin?'ต้องให้แอดมินตรวจ: '+(r.reason||'')+(r.missing&&r.missing.length?'\nขาด: '+r.missing.join(', '):''):'';
    const use=h('button',{type:'button',class:'go'},'ใส่ในช่องพิมพ์'),no=h('button',{type:'button'},'ยกเลิก');
    const overlay=h('div',{class:'overlay'},h('div',{class:'sheet tall'},h('h2',null,'ร่างจาก AI'),note?h('div',{class:'note'},note):null,h('div',{class:'text'},r.draft||''),
      h('div',{class:'meta'},'ตรวจก่อนส่งทุกครั้ง'),h('div',{class:'actions'},no,use)));
    no.onclick=()=>overlay.remove();
    use.onclick=()=>{const ta=S.chat&&S.chat.els&&S.chat.els.ta;if(ta){ta.value=r.draft||'';ta.dispatchEvent(new Event('input'));ta.focus()}overlay.remove();toast('ใส่ร่างแล้ว กรุณาตรวจก่อนส่ง')};
    document.body.append(overlay);
  }catch(e){toast(e.message||'สร้างร่างไม่สำเร็จ')}
  finally{S.aiBusy=false}
}
// ---- สินค้าและราคา (read only; the prices live in the shop database)
async function openCatalog(){
  S.ph='catalog';
  const body=h('div',{class:'ordersbody full'},h('div',{class:'empty'},'กำลังโหลด…'));
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'สินค้าและราคา'),
    S.session.role==='owner'?h('button',{type:'button',class:'barbtn',onclick:()=>openProductManager(()=>{if(S.ph==='catalog')openCatalog()})},'จัดการสินค้า'):null),menuTabs('catalog'),body);
  try{
    const c=await rpc('inbox_catalog',{});
    if(S.ph!=='catalog')return;
    const ruleText=r=>r.type==='unit_price_tier'&&r.unit_price!=null?r.min_qty+' ชิ้นขึ้นไป '+money2(r.unit_price)+' บาท/ชิ้น':(r.percent!=null?r.min_qty+' ชิ้นขึ้นไป ลด '+money2(r.percent)+'%':'');
    const nodes=(c.types||[]).map(t=>h('div',{class:'ocard'},
      h('div',{class:'otop'},h('b',null,t.name),t.design_included?h('span',{class:'chip'},'รวมออกแบบ'):null),
      t.spec?h('div',{class:'meta'},t.spec):null,
      h('div',{class:'items'},(t.sizes||[]).map(z=>h('div',{class:'item'},h('span',null,z.label),h('span',null,money2(z.price)+' บาท')))),
      (t.rules&&t.rules.length)?h('div',{class:'rules'},h('b',null,'ส่วนลดตามจำนวน (นับรวมทุกขนาด)'),...t.rules.map(ruleText).filter(Boolean).map(x=>h('div',null,x))):null));
    if(c.shipping&&c.shipping.length)nodes.push(h('div',{class:'ocard'},h('b',null,'ค่าจัดส่ง'),c.shipping.map(x=>h('div',{class:'kv'},h('span',null,x.label),h('b',null,x.fee==null?'ตามจริง':money2(x.fee)+' บาท')))));
    body.replaceChildren(...(nodes.length?nodes:[h('div',{class:'empty'},'ยังไม่มีสินค้า')]));
  }catch(e){body.replaceChildren(h('div',{class:'empty'},e.message))}
}
// ---- คลังผลงาน: browse, or pick a picture to send into the open chat (pick=true)
function pubUrl(path){
  if(typeof path!=='string'||!path)return null;
  if(/^https:\/\//.test(path))return path;
  if(path.startsWith('/')||path.includes('..'))return null;
  return SB+'/storage/v1/object/public/portfolio/'+path.split('/').map(encodeURIComponent).join('/');
}
const assetPics=new Map();
function isLocalPath(p){return typeof p==='string'&&p.startsWith('/')&&!p.includes('..')&&/\.(jpg|png)$/i.test(p)}
function assetBlob(path){
  const name='sheet-'+path.split('/').pop();
  if(!assetPics.has(name))assetPics.set(name,authed(async()=>{const r=await fetch(API+'/v1/asset?name='+encodeURIComponent(name),{headers:{Authorization:'Bearer '+S.session.token},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw new ApiError(r.status,'โหลดรูปไม่ได้');return r.blob()}).catch(e=>{assetPics.delete(name);throw e}));
  return assetPics.get(name);
}
async function openPortfolio(pick){
  // st.sel: pictures picked to send (pick mode), in the order they were tapped.
  const st={type:'all',size:null,kind:null,tags:new Set(),lib:null,sel:[]};
  const grid=h('div',{class:'pgrid'},...skel(6));
  const typeRow=h('div',{class:'ptypes'});
  const info=h('div',{class:'pinfo'});
  const sendBar=h('div',{class:'psend',style:'display:none'});
  // Pinch the grid like the Photos app: fewer, larger pictures when spreading, more and smaller when pinching in.
  let cols=3;try{cols=Math.min(6,Math.max(1,Number(localStorage.getItem('standbyy.pcols'))||3))}catch(e){}
  const applyCols=()=>{grid.style.setProperty('--cols',String(cols));grid.classList.toggle('nocap',cols>=5);try{localStorage.setItem('standbyy.pcols',String(cols))}catch(e){}};
  applyCols();
  let d0=null;
  const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
  grid.addEventListener('touchstart',e=>{d0=e.touches.length===2?dist(e.touches):null},{passive:true});
  grid.addEventListener('touchmove',e=>{
    if(e.touches.length!==2||d0==null)return;e.preventDefault();
    const sc=dist(e.touches)/d0;
    if(sc>1.3&&cols>1){cols--;applyCols();d0=dist(e.touches)}
    else if(sc<0.75&&cols<6){cols++;applyCols();d0=dist(e.touches)}
  },{passive:false});
  grid.addEventListener('touchend',()=>{d0=null});
  grid.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();if(e.deltaY<0&&cols>1)cols--;else if(e.deltaY>0&&cols<6)cols++;applyCols()},{passive:false});
  let overlay=null;
  if(pick){
    overlay=h('div',{class:'overlay viewer filelayer plibrary'},h('div',{class:'pickhead'},h('b',null,'เลือกรูปส่งเข้าแชท'),closeBtn(()=>overlay.remove(),true)),typeRow,info,grid,sendBar);
    document.body.append(overlay);
  }else{
    S.ph='portfolio';
    root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'คลังผลงาน')),menuTabs('portfolio'),typeRow,info,grid);
  }
  const KINDS=[['portfolio','ผลงานจริง'],['price_sheet','ตารางราคา'],['size_guide','เทียบขนาด']];
  const MAX=10;
  const usable=i=>pubUrl(i.thumb_url||i.file_url)||isLocalPath(i.file_url);
  const nFilters=()=>(st.kind?1:0)+(st.size?1:0)+st.tags.size;
  const filtered=()=>st.lib.images.filter(i=>usable(i)&&(st.type==='all'||i.product_type_id===st.type)&&(!st.size||i.product_size_id===st.size)&&(!st.kind||i.kind===st.kind)&&(!st.tags.size||(i.tags||[]).some(t=>st.tags.has(t))));
  const thumbSrc=new Map();
  const setThumb=(i,img)=>{
    if(isLocalPath(i.file_url))assetBlob(i.file_url).then(b=>{const u=URL.createObjectURL(b);thumbSrc.set(i.id,u);img.src=u}).catch(()=>{});
    else{img.src=pubUrl(i.thumb_url||i.file_url);thumbSrc.set(i.id,img.src)}
  };
  const fullSrc=i=>isLocalPath(i.file_url)?thumbSrc.get(i.id):(pubUrl(i.file_url)||thumbSrc.get(i.id));
  function drawSend(){
    if(!pick)return;
    const n=st.sel.length;
    sendBar.style.display=n?'':'none';
    sendBar.replaceChildren(h('button',{type:'button',class:'linkbtn',onclick:()=>{st.sel=[];draw()}},'ล้าง'),
      h('span',{class:'pcount'},'เลือกแล้ว '+n+' รูป'+(n>=MAX?' (สูงสุด)':'')),
      h('button',{type:'button',class:'primary small',onclick:()=>sendPortfolioMany(st.sel.slice(),overlay,fullSrc)},'ส่ง '+n+' รูป'));
  }
  function openFilters(){
    const lib=st.lib,type=lib.types.find(t=>t.id===st.type);
    const base=lib.images.filter(i=>usable(i)&&(st.type==='all'||i.product_type_id===st.type));
    const sheet=h('div',{class:'sheet tall'});
    const ov=h('div',{class:'overlay',style:'z-index:40',onclick:ev=>{if(ev.target===ov)ov.remove()}},sheet);
    const chip=(text,on,fn,n)=>h('button',{type:'button',class:'fchip'+(on?' on':'')+(n===0?' dim':''),onclick:()=>{fn();render();draw()}},text+(n!=null?' '+n:''));
    const tagCount=new Map();lib.images.forEach(i=>(i.tags||[]).forEach(t=>{if(t)tagCount.set(t,(tagCount.get(t)||0)+1)}));
    const tags=[...tagCount.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(x=>x[0]);
    function render(){
      const sec=(title,nodes)=>h('div',{class:'fsec'},h('div',{class:'flabel'},title),h('div',{class:'fwrap'},nodes));
      sheet.replaceChildren(sheetHead('ตัวกรอง',()=>ov.remove()),
        sec('ประเภทรูป',[chip('ทุกประเภท',!st.kind,()=>{st.kind=null}),...KINDS.map(([k,t])=>chip(t,st.kind===k,()=>{st.kind=st.kind===k?null:k},base.filter(i=>i.kind===k).length))]),
        type&&type.sizes&&type.sizes.length?sec('ขนาด ('+type.name+')',[chip('ทุกขนาด',!st.size,()=>{st.size=null}),...type.sizes.map(z=>chip(z.label,st.size===z.id,()=>{st.size=st.size===z.id?null:z.id},base.filter(i=>i.product_size_id===z.id).length))]):h('div',{class:'meta'},'เลือกประเภทสินค้าด้านบนก่อน จึงกรองตามขนาดได้'),
        sec('แท็ก',tags.length?tags.map(t=>chip(t,st.tags.has(t),()=>{st.tags.has(t)?st.tags.delete(t):st.tags.add(t)})):[h('span',{class:'meta'},'ยังไม่มีแท็ก')]),
        h('div',{class:'actions'},h('button',{type:'button',onclick:()=>{st.kind=null;st.size=null;st.tags.clear();render();draw()}},'ล้างตัวกรอง'),h('button',{type:'button',class:'go',onclick:()=>ov.remove()},'ดู '+filtered().length+' รูป')));
    }
    render();document.body.append(ov);
  }
  function draw(){
    const lib=st.lib;if(!lib)return;
    const chip=(text,on,fn)=>h('button',{type:'button',class:'fchip'+(on?' on':''),onclick:fn},text);
    const nf=nFilters();
    typeRow.replaceChildren(h('div',{class:'tabs scroll noscrollbar'},[chip('ทั้งหมด',st.type==='all',()=>{st.type='all';st.size=null;draw()}),...lib.types.map(t=>chip(t.name,st.type===t.id,()=>{st.type=t.id;st.size=null;draw()}))]),
      h('button',{type:'button',class:'filterbtn'+(nf?' on':''),onclick:openFilters},'ตัวกรอง'+(nf?' '+nf:'')));
    const items=filtered();
    info.textContent=items.length+' รูป — '+(pick?'แตะเพื่อเลือก กดค้างเพื่อดูรูปใหญ่':'แตะเพื่อดูรูปใหญ่')+' ถ่างหรือบีบนิ้วเพื่อซูม';
    grid.replaceChildren(...(items.length?items.map((i,idx)=>{
      const img=h('img',{alt:i.caption||i.type_name||'ผลงาน',loading:'lazy',decoding:'async',referrerpolicy:'no-referrer'});setThumb(i,img);
      const k=st.sel.findIndex(x=>x.id===i.id);
      const cell=h('div',{class:'pcell'+(k>=0?' sel':''),role:'button',tabindex:'0','aria-pressed':pick?String(k>=0):null},
        h('div',{class:'pbox'},img,pick?h('span',{class:'pcheck'},k>=0?String(k+1):''):null),
        h('span',null,i.caption||[i.type_name,i.size_label].filter(Boolean).join(' ')));
      let t=null,long=false;
      cell.addEventListener('touchstart',()=>{long=false;t=setTimeout(()=>{long=true;viewPics(items.map(fullSrc),idx)},500)},{passive:true});
      cell.addEventListener('touchmove',()=>clearTimeout(t),{passive:true});
      cell.addEventListener('touchend',()=>clearTimeout(t));
      cell.addEventListener('contextmenu',e=>{e.preventDefault();viewPics(items.map(fullSrc),idx)});
      cell.addEventListener('click',()=>{
        if(long)return;
        if(!pick){viewPics(items.map(fullSrc),idx);return}
        const at=st.sel.findIndex(x=>x.id===i.id);
        if(at>=0)st.sel.splice(at,1);else if(st.sel.length>=MAX){toast('เลือกได้ครั้งละไม่เกิน '+MAX+' รูป');return}else st.sel.push(i);
        draw();
      });
      return cell;
    }):[h('div',{class:'empty'},'ไม่มีรูปที่ตรงกับตัวกรอง')]));
    drawSend();
  }
  try{st.lib=await rpc('inbox_portfolio',{});if(!pick&&S.ph!=='portfolio')return;draw()}
  catch(e){grid.replaceChildren(h('div',{class:'empty'},e.message))}
}
// Send several library pictures into the open chat: one confirmation, then one LINE picture each (each counts against the LINE quota).
async function sendPortfolioMany(items,library,fullSrc){
  const id=S.open,c=conv(id);if(!c||!items.length)return;
  if(sendBlock()){toast(sendBlock());return}
  const go=h('button',{type:'button',class:'go'},'ส่ง '+items.length+' รูป'),cancel=h('button',{type:'button'},'ยกเลิก');
  const status=h('div',{class:'meta'},'ส่งเป็นรูปแยกกัน '+items.length+' ข้อความ (นับโควต้า LINE '+items.length+' ข้อความ)');
  const strip=h('div',{class:'pstrip'},items.map(i=>h('img',{src:fullSrc(i)||'',alt:'',referrerpolicy:'no-referrer'})));
  const overlay=h('div',{class:'overlay',style:'z-index:45'},h('div',{class:'sheet'},h('h2',null,'ส่งรูป '+items.length+' รูปถึง '+(c.customer||'ลูกค้า')+' ทาง LINE?'),strip,status,h('div',{class:'actions'},cancel,go)));
  cancel.onclick=()=>overlay.remove();
  go.onclick=async()=>{
    go.disabled=cancel.disabled=true;S.sending=true;
    const done=[];
    try{
      for(const [k,item] of items.entries()){
        status.textContent='กำลังส่ง '+(k+1)+' / '+items.length+' …';
        let blob;
        if(isLocalPath(item.file_url))blob=await assetBlob(item.file_url);
        else{const r=await fetch(pubUrl(item.file_url),{credentials:'omit',referrerPolicy:'no-referrer'});if(!r.ok)throw new Error('โหลดรูปที่ '+(k+1)+' ไม่ได้');blob=await r.blob()}
        const jpeg=await shrink(blob);
        const cur=conv(id);
        const image=await blobB64(jpeg),upload=v=>api('/v1/line-image',{id,version:v,image,mobile:true});
        let up;try{up=await upload(cur.version)}catch(e){if(e.status!==409)throw e;await poll(true);const n=conv(id);if(!n)throw e;up=await upload(n.version)}
        await doSend(id,null,uuid(),up.mediaID);
        done.push(item.id);
        await poll(true);
      }
      overlay.remove();if(library)library.remove();toast('ส่งรูปแล้ว '+done.length+' รูป');
    }catch(err){
      if(err.status===429&&/โควต้า/.test(err.message||''))S.quotaFull=true;
      status.textContent=(done.length?'ส่งไปแล้ว '+done.length+' รูป แล้วหยุด: ':'ส่งไม่สำเร็จ: ')+(err.message||'');
      cancel.disabled=false;cancel.textContent='ปิด';
    }finally{
      S.sending=false;refreshSend();
      if(done.length){rpc('inbox_portfolio_used',{p_ids:done}).catch(()=>{});if(S.chat)fetchNew()}
    }
  };
  document.body.append(overlay);
}
// Full-screen viewer; with a list, swipe left/right moves between pictures.
function viewPics(list,start){
  list=list.filter(Boolean);if(!list.length)return;
  let k=Math.max(0,Math.min(start,list.length-1));
  const img=h('img',{alt:'รูปภาพ',referrerpolicy:'no-referrer'});
  const count=h('div',{class:'vcount'});
  const show=()=>{img.src=list[k];count.textContent=list.length>1?(k+1)+' / '+list.length:''};
  const o=h('div',{class:'overlay viewer'},img,count,h('div',{class:'layerclose'},closeBtn(()=>o.remove(),true)));
  let x0=null;
  o.addEventListener('touchstart',e=>{x0=e.touches.length===1?e.touches[0].clientX:null},{passive:true});
  o.addEventListener('touchend',e=>{if(x0==null)return;const dx=e.changedTouches[0].clientX-x0;x0=null;
    if(Math.abs(dx)>50&&list.length>1){k=(k+(dx<0?1:-1)+list.length)%list.length;show()}else if(Math.abs(dx)<8&&e.target===o)o.remove()});
  o.addEventListener('click',e=>{if(e.target===o&&!('ontouchstart' in window))o.remove()});
  show();document.body.append(o);
}

// ---- payment (slip required) and shipping for an order
async function uploadSlip(orderId,blob){
  const path=orderId.toLowerCase()+'/slip-'+uuid()+'.jpg';
  await authed(async()=>{
    const r=await fetch(SB+'/storage/v1/object/attachments/'+path,{method:'POST',headers:{apikey:S.session.publicKey,Authorization:'Bearer '+S.session.token,'Content-Type':'image/jpeg','x-upsert':'false'},body:blob,credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw new ApiError(r.status,'อัปโหลดสลิปไม่สำเร็จ กรุณาลองใหม่');
  });
  return path;
}
function paymentBlock(d,redraw){
  const box=h('div',{class:'ocard'},h('b',null,'การชำระเงิน'),h('div',{class:'empty small'},'กำลังโหลด…'));
  (async()=>{
    try{
      const info=await rpc('inbox_order_payment',{p_order:d.id});
      const rows=[h('b',null,'การชำระเงิน'),h('div',{class:'kv'},h('span',null,'สถานะ'),h('b',null,PAY[info.payment_status]||'ยังไม่ชำระ')),
        h('div',{class:'kv'},h('span',null,'ยอดรวม'),h('b',null,baht(info.total)))];
      if(info.deposit_amount)rows.push(h('div',{class:'kv'},h('span',null,'รับมัดจำแล้ว'),h('b',null,baht(info.deposit_amount))));
      if(info.slips)rows.push(h('div',{class:'meta'},'สลิป '+info.slips+' ใบ'));
      const allowed=info.status!=='cancelled'&&(info.status!=='done'||info.is_owner);
      if(allowed&&info.payment_status!=='paid'){
        if(info.payment_status==='unpaid')rows.push(h('button',{type:'button',class:'sumbtn',onclick:()=>paymentSheet(info,'deposit',redraw)},'รับมัดจำ…'));
        rows.push(h('button',{type:'button',class:'sumbtn',onclick:()=>paymentSheet(info,'paid',redraw)},'บันทึกชำระครบ…'));
      }
      box.replaceChildren(...rows);
    }catch(e){box.replaceChildren(h('b',null,'การชำระเงิน'),h('div',{class:'note err'},e.message))}
  })();
  return box;
}
function paymentSheet(info,mode,redraw){
  const already=info.deposit_amount||0;
  const amount=h('input',{type:'number',inputmode:'decimal',placeholder:'บาท',min:'1'});
  const file=h('input',{type:'file',accept:'image/*',style:'display:none'});
  const preview=h('img',{class:'pic',alt:'สลิป',style:'display:none;align-self:center;max-height:240px'});
  const pick=h('button',{type:'button',class:'sumbtn'},'เลือกรูปสลิป (บังคับ)');
  let slip=null;
  pick.onclick=()=>file.click();
  file.onchange=async()=>{const f=file.files[0];file.value='';if(!f)return;
    try{slip=await shrink(f);preview.src=URL.createObjectURL(slip);preview.style.display='';pick.textContent='เปลี่ยนรูปสลิป';err.style.display='none'}
    catch(e){err.textContent=e.message;err.style.display=''}};
  const err=h('div',{class:'note err',style:'display:none'});
  const go=h('button',{type:'button',class:'go'},'บันทึก'),cancel=h('button',{type:'button'},'ยกเลิก');
  const quick=mode==='deposit'?h('div',{class:'tabs'},[0.3,0.5,1].map(r=>h('button',{type:'button',onclick:()=>{amount.value=Math.round(info.total*r)}},r===1?'เต็มจำนวน':Math.round(r*100)+'%'))):null;
  const overlay=h('div',{class:'overlay'},h('div',{class:'sheet tall'},h('h2',null,(mode==='deposit'?'รับมัดจำ ':'บันทึกชำระครบ ')+info.order_no),
    h('div',{class:'kv'},h('span',null,'ยอดรวมทั้งบิล'),h('b',null,baht(info.total))),
    already?h('div',{class:'kv'},h('span',null,'รับมาแล้ว'),h('b',null,baht(already))):null,
    mode==='paid'?h('div',{class:'kv'},h('span',null,'ยอดคงเหลือ'),h('b',null,baht(Math.max(0,info.total-already)))):null,
    mode==='deposit'?h('label',{class:'fld'},h('span',null,'ยอดมัดจำ (บาท)'),amount):null,quick,
    pick,file,preview,err,h('div',{class:'actions'},cancel,go)));
  cancel.onclick=()=>overlay.remove();
  go.onclick=async()=>{
    err.style.display='none';
    let dep=null;
    if(mode==='deposit'){dep=Number(amount.value);if(!(dep>0&&dep<=info.total)){err.textContent='ยอดมัดจำต้องมากกว่า 0 และไม่เกินยอดรวม';err.style.display='';return}}
    if(!slip){err.textContent='กรุณาเลือกรูปสลิปโอนเงิน';err.style.display='';return}
    if(!confirm((mode==='deposit'?'บันทึกรับมัดจำ '+baht(dep):'บันทึกชำระครบ')+' ของ '+info.order_no+'?'))return;
    go.disabled=cancel.disabled=true;
    try{
      const path=await uploadSlip(info.order_id,slip);
      await rpc('inbox_set_order_payment',{p_order:info.order_id,p_status:mode,p_expected:info.payment_status,p_deposit_amount:dep,p_slip_path:path});
      overlay.remove();toast('บันทึกการชำระเงินแล้ว');redraw();
    }catch(e){err.textContent=e.message;err.style.display='';go.disabled=cancel.disabled=false}
  };
  document.body.append(overlay);
}
function shippingBlock(d,redraw){
  const box=h('div',{class:'ocard'},h('b',null,'จัดส่งและหมายเหตุ'),h('div',{class:'empty small'},'กำลังโหลด…'));
  (async()=>{
    try{
      const info=await rpc('inbox_order_shipping',{p_order:d.id});
      if(info.status==='cancelled'){box.replaceChildren(h('b',null,'จัดส่งและหมายเหตุ'),h('div',{class:'meta'},'ออเดอร์ที่ยกเลิกแล้วแก้ไขไม่ได้'));return}
      const shipped=['shipped','done'].includes(info.status);
      const method=h('select',{disabled:shipped},info.options.map(o=>h('option',{value:o.method,selected:o.method===info.shipping_method},o.label+(o.fee==null?' • ตามจริง':' • '+money2(o.fee)+' บาท'))));
      const fee=h('input',{type:'number',inputmode:'decimal',disabled:shipped});fee.value=info.shipping_fee;
      const feeRow=h('label',{class:'fld'},h('span',null,'ค่าส่ง (บาท)'),fee);
      const addr=h('textarea',{rows:3,placeholder:info.customer_address?'ที่อยู่ลูกค้า: '+info.customer_address:'ที่อยู่ผู้รับ'});addr.value=info.shipping_address||'';
      const save=h('input',{type:'checkbox'});
      const track=h('input',{type:'text'});track.value=info.tracking_no||'';
      const note=h('textarea',{rows:2,disabled:shipped});note.value=info.internal_note||'';
      const msg=h('div',{class:'note err',style:'display:none'});
      const opt=()=>info.options.find(o=>o.method===method.value);
      const sync=()=>{const o=opt();feeRow.style.display=(o&&o.fee==null&&method.value!=='pending')?'':'none'};
      method.onchange=sync;sync();
      const btn=h('button',{type:'button',class:'sumbtn'},'บันทึก');
      btn.onclick=async()=>{
        const o=opt(),changed=method.value!==info.shipping_method;
        const feeVal=o&&o.fee==null&&(changed||Number(fee.value)!==info.shipping_fee)?Number(fee.value||0):null;
        const addrChanged=addr.value!==(info.shipping_address||'')||save.checked;
        btn.disabled=true;msg.style.display='none';
        try{
          const r=await rpc('inbox_update_order_shipping',{p_order:d.id,p_expected_method:info.shipping_method,p_method:changed?method.value:null,p_fee:feeVal,
            p_address:addrChanged?addr.value:null,p_save_address:save.checked,p_tracking:track.value!==(info.tracking_no||'')?track.value:null,p_note:note.value!==(info.internal_note||'')?note.value:null});
          toast(r.changes&&r.changes.length?'บันทึก '+r.changes.join(', ')+' แล้ว':'ไม่มีการเปลี่ยนแปลง');redraw();
        }catch(e){msg.textContent=e.message;msg.style.display='';btn.disabled=false}
      };
      box.replaceChildren(...[h('b',null,'จัดส่งและหมายเหตุ'),
        info.shipping_method==='pending'?h('div',{class:'note'},'ยังไม่เลือกวิธีส่ง'):null,
        h('label',{class:'fld'},h('span',null,'วิธีจัดส่ง'),method),feeRow,
        h('label',{class:'fld'},h('span',null,'ที่อยู่จัดส่ง'),addr),
        h('label',{class:'chk'},save,' บันทึกเป็นที่อยู่ตั้งต้นของลูกค้าด้วย'),
        h('label',{class:'fld'},h('span',null,'เลขพัสดุ'),track),
        h('label',{class:'fld'},h('span',null,'หมายเหตุภายใน'),note),msg,btn].filter(Boolean));
    }catch(e){box.replaceChildren(h('b',null,'จัดส่งและหมายเหตุ'),h('div',{class:'note err'},e.message))}
  })();
  return box;
}

// Needs my shift and this chat: a popup offers "เข้าเวรและรับแชท" and continues once done (resolves false when cancelled or not allowed).
function ensureShiftAndChat(chat,why){
  return new Promise(async resolve=>{
    let cur=conv(chat);if(!cur){resolve(false);return}
    if(onDuty()&&cur.owner===S.session.id){resolve(true);return}
    if(cur.owner&&cur.owner!==S.session.id){toast('แชทนี้เป็นของ '+adminName(cur.owner)+' ต้องให้เจ้าของปล่อยหรือส่งต่อก่อน');resolve(false);return}
    const go=h('button',{type:'button',class:'go'},onDuty()?'รับแชทนี้':'เข้าเวรและรับแชท'),no=h('button',{type:'button'},'ยกเลิก');
    const note=h('div',{class:'note err',style:'display:none'});
    const overlay=h('div',{class:'overlay',style:'z-index:60'},h('div',{class:'sheet'},h('h2',null,'ต้องเข้าเวรและรับแชทก่อน'),
      h('div',{class:'kv'},h('span',null,'เวรของคุณ'),h('b',null,onDuty()?'เข้าเวรอยู่':'ยังไม่ได้เข้าเวร')),
      h('div',{class:'kv'},h('span',null,'ผู้ดูแลแชทนี้'),h('b',null,cur.owner?adminName(cur.owner):'ยังไม่มี')),
      h('div',{class:'meta'},why||'ระบบกำหนดให้เข้าเวรและเป็นผู้ดูแลแชทนี้ก่อนจึงทำรายการนี้ได้'),note,h('div',{class:'actions'},no,go)));
    no.onclick=()=>{overlay.remove();resolve(false)};
    go.onclick=async()=>{
      go.disabled=no.disabled=true;note.style.display='none';
      try{
        cur=conv(chat);
        if(!onDuty())await api('/v1/shift',{onDuty:true});
        await poll(true);cur=conv(chat);
        if(cur&&!cur.owner)await api('/v1/claim',{id:chat});
        await poll(true);overlay.remove();resolve(true);
      }catch(e){note.textContent=e.message;note.style.display='';go.disabled=no.disabled=false}
    };
    document.body.append(overlay);
  });
}

// ---- create an order draft from the chat (same rules as the Mac app; the server prices catalog lines)
function todayInput(){return new Date().toLocaleDateString('en-CA',{timeZone:tz})}
async function openDraftOrder(){
  const chat=S.open,c=conv(chat);if(!c)return;
  const lines=[];const requestID=uuid();
  const layer=h('div',{class:'overlay viewer filelayer'});
  const head=h('div',{class:'pickhead'},h('b',null,'สร้างออเดอร์ให้ '+(c.customer||'ลูกค้า')),closeBtn(()=>{layer.remove();toast('เก็บข้อมูลที่กรอกไว้ให้แล้ว')},true));
  const body=h('div',{class:'ordersbody full'},h('div',{class:'empty'},'กำลังโหลดตารางสินค้า…'));
  layer.append(head,body);document.body.append(layer);
  let catalog,reasons=[];
  try{catalog=await rpc('inbox_draft_catalog',{});reasons=((await rpc('inbox_quick_texts',{}).catch(()=>({}))).discount_reasons)||[]}
  catch(e){body.replaceChildren(h('div',{class:'empty'},e.message));return}
  const types=[...new Set(catalog.map(z=>z.product))];
  const typeSel=h('select',null,[h('option',{value:''},'เลือกประเภทสินค้า'),...types.map(t=>h('option',{value:t},t))]);
  const sizeSel=h('select',{disabled:true},[h('option',{value:''},'เลือกขนาด')]);
  typeSel.onchange=()=>{
    const list=catalog.filter(z=>z.product===typeSel.value);
    sizeSel.replaceChildren(h('option',{value:''},list.length?'เลือกขนาด':'เลือกประเภทสินค้าก่อน'),...list.map(z=>h('option',{value:z.id},z.size+' · '+money2(z.price)+' บาท')));
    sizeSel.disabled=!list.length;
  };
  const qty=h('input',{type:'number',inputmode:'numeric',min:'1',max:'999',value:'1'});
  const custom=h('input',{type:'checkbox'});
  const cSize=h('input',{type:'text',placeholder:'ขนาดพิเศษ (เช่น 80×200 ซม.)'}),cPrice=h('input',{type:'number',inputmode:'decimal',placeholder:'ราคาต่อชิ้น (บาท)'});
  const customBox=h('div',{style:'display:none;gap:8px;flex-direction:column'},cSize,cPrice);
  custom.onchange=()=>{customBox.style.display=custom.checked?'flex':'none';sizeSel.style.display=custom.checked?'none':''};
  const list=h('div',{class:'items'});
  const totalEl=h('div',{class:'kv'});
  const needed=h('input',{type:'date',min:todayInput()});
  const ship=h('select',null,[['pending','รอคอนเฟิร์ม'],['ems','EMS'],['grab_normal','Grab (ร้านเรียก)'],['grab_from_customer','Grab (ลูกค้าเรียก)'],['pickup','รับที่ร้าน']].map(([v,t])=>h('option',{value:v},t)));
  const note=h('textarea',{rows:3,placeholder:'เช่น รายละเอียดแบบ หรือสิ่งที่ต้องระวัง'});
  const dType=h('select',null,[['none','ไม่มีส่วนลด'],['percent','ส่วนลด %'],['amount','ส่วนลดเป็นเงิน']].map(([v,t])=>h('option',{value:v},t)));
  const dVal=h('input',{type:'number',inputmode:'decimal',placeholder:'ค่าส่วนลด'});
  const dReason=h('input',{type:'text',placeholder:'เหตุผลส่วนลด',list:'dreasons'});
  const dl=h('datalist',{id:'dreasons'},reasons.map(r=>h('option',{value:r})));
  const err=h('div',{class:'note err',style:'display:none'});
  const itemsTotal=()=>lines.reduce((n,l)=>n+l.price*l.quantity,0);
  const redraw=()=>{
    list.replaceChildren(...(lines.length?lines.map((l,i)=>h('div',{class:'item'},h('span',null,l.label+(l.custom?' (ขนาดพิเศษ)':'')+' × '+l.quantity),h('span',null,baht(l.price*l.quantity)+' ',(b=>{b.setAttribute('aria-label','ลบรายการนี้');return b})(closeBtn(()=>{lines.splice(i,1);redraw()}))))):[h('div',{class:'meta'},'ยังไม่มีรายการ')]));
    totalEl.replaceChildren(h('span',null,'รวมก่อนส่วนลด'),h('b',null,baht(itemsTotal())));
    if(typeof persist==='function')persist();
  };
  const add=h('button',{type:'button',class:'sumbtn'},'เพิ่มรายการ');
  add.onclick=()=>{
    err.style.display='none';const q=Number(qty.value);
    if(!Number.isInteger(q)||q<1||q>999){err.textContent='จำนวนต้องเป็นเลข 1-999';err.style.display='';return}
    if(lines.length>=50){err.textContent='ใส่ได้ไม่เกิน 50 รายการ';err.style.display='';return}
    if(custom.checked){const price=Number(cPrice.value);
      if(!typeSel.value||!cSize.value.trim()||!(price>=0)||cPrice.value===''){err.textContent='เลือกประเภทสินค้า และกรอกขนาดกับราคาให้ครบ';err.style.display='';return}
      lines.push({custom:true,label:typeSel.value+' '+cSize.value.trim(),price,quantity:q,payload:{product_name:typeSel.value,size_label:cSize.value.trim(),quantity:q,unit_price:price}});
      cSize.value=cPrice.value='';
    }else{const z=catalog.find(x=>x.id===sizeSel.value);if(!z){err.textContent=typeSel.value?'เลือกขนาดก่อน':'เลือกประเภทสินค้าและขนาดก่อน';err.style.display='';return}
      lines.push({label:z.product+' '+z.size,price:z.price,quantity:q,payload:{size_id:z.id,quantity:q}});sizeSel.value=''}
    qty.value='1';redraw();
  };
  const save=h('button',{type:'button',class:'sumbtn'},'บันทึกร่าง');
  save.onclick=async()=>{
    err.style.display='none';
    const fail=t=>{err.textContent=t;err.style.display='';save.disabled=false};
    if(!lines.length)return fail('เพิ่มรายการสินค้าก่อน');
    if(!needed.value)return fail('เลือกวันที่ลูกค้าต้องการใช้งาน');
    const dv=Number(dVal.value||0),dt=dType.value;
    if(dt!=='none'&&dv>0){if(dt==='percent'&&dv>100)return fail('ส่วนลดไม่เกิน 100%');if(!dReason.value.trim())return fail('ใส่เหตุผลส่วนลด')}
    if(!confirm('บันทึกออเดอร์ร่างของ '+(c.customer||'ลูกค้า')+' ('+lines.length+' รายการ)?'))return;
    save.disabled=true;
    try{
      if(!await ensureShiftAndChat(chat,'ต้องเข้าเวรและเป็นผู้ดูแลแชทนี้ก่อนจึงบันทึกออเดอร์ได้ ข้อมูลที่กรอกยังอยู่ครบ')){save.disabled=false;return}
      const draft=await rpc('inbox_create_order_draft',{p_id:requestID,p_conversation:chat,p_needed:needed.value,p_shipping:ship.value,p_items:lines.map(l=>l.payload),p_note:note.value.trim()});
      let extra='';
      if(dt!=='none'&&dv>0){
        try{const fresh=await rpc('inbox_order_detail',{p_order:draft.id});
          const r=await rpc('inbox_set_order_discount',{p_order:draft.id,p_type:dt,p_value:dv,p_reason:dReason.value.trim(),p_expected_total:fresh.total});
          if(r&&r.discount_needs_approval)extra=' (ส่วนลดรอเจ้าของร้านอนุมัติ)'}
        catch(e){extra=' แต่ใส่ส่วนลดไม่สำเร็จ: '+e.message}
      }
      try{localStorage.removeItem(key)}catch(e){}
      layer.remove();toast('บันทึกออเดอร์ '+draft.order_no+' แล้ว'+extra);openChatOrders();
    }catch(e){fail(e.message)}
  };
  const fld=(t,el)=>h('label',{class:'fld'},h('span',null,t),el);
  // The form is kept on this phone until the order is saved, so closing the page never loses it.
  const key='standbyy.draft.'+chat;
  const persist=()=>{try{localStorage.setItem(key,JSON.stringify({lines,needed:needed.value,ship:ship.value,note:note.value,dType:dType.value,dVal:dVal.value,dReason:dReason.value}))}catch(e){}};
  try{const sv=JSON.parse(localStorage.getItem(key)||'null');
    if(sv){(sv.lines||[]).forEach(l=>lines.push(l));needed.value=sv.needed||'';ship.value=sv.ship||'pending';note.value=sv.note||'';dType.value=sv.dType||'none';dVal.value=sv.dVal||'';dReason.value=sv.dReason||''}}catch(e){}
  layer.addEventListener('input',persist);layer.addEventListener('change',persist);
  body.replaceChildren(
    h('div',{class:'ocard'},h('b',null,'รายการสินค้า'),list,totalEl),
    h('div',{class:'ocard'},h('b',null,'เพิ่มสินค้า'),fld('ประเภท',typeSel),fld('ขนาด',sizeSel),customBox,h('label',{class:'chk'},custom,' ขนาดพิเศษ (กำหนดราคาเอง)'),fld('จำนวน',qty),add),
    h('div',{class:'ocard'},h('b',null,'ส่วนลด'),dType,dVal,dReason,dl),
    h('div',{class:'ocard'},h('b',null,'วันใช้งานและการจัดส่ง'),fld('วันที่ลูกค้าต้องการใช้งาน',needed),fld('รับสินค้า',ship)),
    h('div',{class:'ocard'},h('b',null,'โน้ตออเดอร์'),note),
    h('div',{class:'meta'},'ปิดหน้านี้ได้ ข้อมูลที่กรอกจะถูกเก็บไว้จนกว่าจะบันทึกออเดอร์'),
    h('div',{class:'meta'},'ราคาเป็นราคาก่อนส่วนลดตามจำนวน ระบบคำนวณส่วนลดตามจำนวนเมื่อบันทึก วันผลิตเริ่มนับหลังยืนยันสั่งงาน'),
    err,save);
  redraw();
}
// ---- confirm an order from its chat (the server checks shift, ownership, chat version and lead time)
async function confirmOrderSheet(d,redraw){
  const chat=S.open,c=conv(chat);if(!c)return;
  const body=h('div',{class:'ordersbody'},h('div',{class:'empty'},'กำลังตรวจแผนงาน…'));
  const close=h('button',{type:'button'},'ยกเลิก'),go=h('button',{type:'button',class:'go',disabled:true},'ยืนยันสั่งงาน');
  const overlay=h('div',{class:'overlay'},h('div',{class:'sheet tall'},h('h2',null,'ยืนยันสั่งงาน '+d.order_no),body,h('div',{class:'actions'},close,go)));
  close.onclick=()=>overlay.remove();document.body.append(overlay);
  try{
    const plan=await rpc('inbox_confirm_order_preview',{p_conversation:chat,p_order:d.id});
    const rg=(a,b)=>a===b?dateTh(a):dateTh(a)+' – '+dateTh(b);
    const kv=(k,v)=>h('div',{class:'kv'},h('span',null,k),h('b',null,v));
    const msgs=((S.chat&&S.chat.messages)||[]).filter(m=>m.direction==='inbound'&&m.body&&m.body!=='ข้อความถูกยกเลิก').slice(-15).reverse();
    const ev=h('select',null,[h('option',{value:''},'ไม่อ้างอิงข้อความ'),...msgs.map(m=>h('option',{value:m.id},hm(ts(m.created)||0)+' • '+String(m.body).slice(0,50)))]);
    const risky=plan.lead_time_status!=='ok';
    const ack=h('input',{type:'checkbox'});
    const nodes=[kv('รายการสินค้า',plan.item_count+' รายการ'),kv('ยอดรวม',baht(plan.total)),kv('ผลิตเสร็จประมาณ',rg(plan.production_from,plan.production_to)),
      kv('ส่งออก',rg(plan.ship_from,plan.ship_to)),kv('ถึงลูกค้าประมาณ',rg(plan.arrival_from,plan.arrival_to)),kv('วันที่ต้องการใช้งาน',dateTh(plan.needed_by)),
      plan.shipping_pending?h('div',{class:'note'},'ยังไม่เลือกวิธีส่ง ระบบประเมินเวลาขนส่งแบบเผื่อไว้'):null,
      risky?h('div',{class:'note err'},'อาจไม่ทันวันใช้งาน ('+plan.lead_time_status+')'):null,
      risky?h('label',{class:'chk'},ack,' ประเมินงานเร่งแล้ว ยืนยันรับงานแม้อาจไม่ทันวันใช้งาน'):null,
      h('label',{class:'fld'},h('span',null,'ข้อความที่ลูกค้ายืนยัน'),ev)];
    if(!plan.can_confirm)nodes.push(h('div',{class:'note err'},plan.item_count===0?'เพิ่มรายการสินค้าในออเดอร์ก่อนยืนยัน':'ออเดอร์นี้ไม่ได้อยู่ในสถานะรอคอนเฟิร์ม'));
    const msg=h('div',{class:'note err',style:'display:none'});nodes.push(msg);
    body.replaceChildren(...nodes.filter(Boolean));go.disabled=!plan.can_confirm;
    go.onclick=async()=>{
      msg.style.display='none';
      if(risky&&!ack.checked){msg.textContent='ติ๊กยืนยันรับงานเร่งก่อน';msg.style.display='';return}
      go.disabled=close.disabled=true;
      try{
        if(!await ensureShiftAndChat(chat,'ต้องเข้าเวรและเป็นผู้ดูแลแชทนี้ก่อนจึงยืนยันสั่งงานได้')){go.disabled=close.disabled=false;return}
        const cur=conv(chat);
        const r=await rpc('inbox_confirm_order',{p_conversation:chat,p_order:d.id,p_chat_version:cur.version,p_evidence_message:ev.value||null,p_acknowledge_risk:!!ack.checked});
        overlay.remove();toast(r.already?'ออเดอร์นี้ยืนยันไว้แล้ว':'ยืนยันสั่งงานแล้ว · ผลิตเสร็จประมาณ '+rg(r.production_from,r.production_to));
        await poll(true);redraw();
      }catch(e){msg.textContent=e.message;msg.style.display='';go.disabled=false;close.disabled=false}
    };
  }catch(e){body.replaceChildren(h('div',{class:'note err'},e.message))}
}

// ---- ตั้งค่า: LINE message allowance (from LINE itself), notifications, account
function apiGet(path){return authed(async()=>{
  const r=await timedFetch(API+path,{headers:{Authorization:'Bearer '+S.session.token},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'},20000);
  let d=null;try{d=JSON.parse(r.text)}catch(e){}
  if(!r.ok)throw new ApiError(r.status,(d&&(d.message||d.error))||('ผิดพลาด ('+r.status+')'));
  return d;
})}
function openSettings(){
  S.ph='settings';
  const quota=h('div',{class:'ocard'},h('b',null,'ข้อความ LINE เดือนนี้'),h('div',{class:'empty small'},'กำลังถาม LINE…'));
  const loadQuota=async()=>{
    quota.replaceChildren(h('b',null,'ข้อความ LINE เดือนนี้'),h('div',{class:'empty small'},'กำลังถาม LINE…'));
    try{
      const q=await apiGet('/v1/line/quota');
      const nodes=[h('b',null,'ข้อความ LINE เดือนนี้')];
      if(q.type==='limited'){
        const pct=q.limit?Math.min(100,Math.round(q.used/q.limit*100)):100,left=Math.max(0,q.limit-q.used);
        nodes.push(h('div',{class:'kv'},h('span',null,'ใช้ไป'),h('b',null,q.used.toLocaleString('en-US')+' / '+q.limit.toLocaleString('en-US'))),
          h('div',{class:'qbar'},h('div',{style:'width:'+pct+'%'+(pct>=90?';background:var(--danger)':'')})),
          h('div',{class:'kv'},h('span',null,'เหลือ'),h('b',null,left.toLocaleString('en-US')+' ข้อความ')));
        if(left===0)nodes.push(h('div',{class:'note err'},'โควต้าเต็มแล้ว ส่งจากแอปไม่ได้จนถึงเดือนหน้าหรือจนกว่าจะอัปเกรดแพ็กเกจ ระหว่างนี้ตอบลูกค้าใน LINE OA Manager ได้'));
        else if(pct>=90)nodes.push(h('div',{class:'note'},'ใกล้เต็มแล้ว'));
      }else nodes.push(h('div',{class:'kv'},h('span',null,'ใช้ไป'),h('b',null,q.used.toLocaleString('en-US')+' ข้อความ (แพ็กเกจไม่จำกัด)')));
      nodes.push(h('div',{class:'meta'},'ตัวเลขจาก LINE โดยตรง นับเฉพาะข้อความที่ส่งจากระบบ (ข้อความที่ตอบในหน้าแชทของ LINE OA Manager ไม่นับ)'),
        h('button',{type:'button',class:'linkbtn',onclick:loadQuota},'อัปเดตตัวเลข'));
      quota.replaceChildren(...nodes);
    }catch(e){quota.replaceChildren(h('b',null,'ข้อความ LINE เดือนนี้'),h('div',{class:'note err'},e.message),h('button',{type:'button',class:'linkbtn',onclick:loadQuota},'ลองใหม่'))}
  };
  // Any admin lets the chatbot answer product questions while admins are on shift (POST /v1/bot/shift).
  const BOT_MODES={off:'ปิด',shadow:'เงา (ไม่ส่ง)',test:'ทดสอบในแชทที่เลือก',on:'เปิดทุกแชท'};
  const bot=h('div',{class:'ocard'},h('b',null,'แชทบอท'),h('div',{class:'empty small'},'กำลังโหลด…'));
  const loadBot=async()=>{
    try{
      const b=await apiGet('/v1/bot');
      const sw=h('input',{type:'checkbox',checked:b.answer_on_shift===true,disabled:typeof b.answer_on_shift!=='boolean'});
      sw.onchange=async()=>{
        const on=sw.checked;sw.disabled=true;
        try{const r=await api('/v1/bot/shift',{on});sw.checked=r.answer_on_shift===true;toast(on?'บอทตอบเรื่องสินค้าระหว่างเวรแล้ว':'บอทหยุดตอบระหว่างเวรแล้ว')}
        catch(e){sw.checked=!on;toast(e.message)}
        sw.disabled=false;
      };
      bot.replaceChildren(h('b',null,'แชทบอท'),h('div',{class:'kv'},h('span',null,'โหมด'),h('b',null,BOT_MODES[b.mode]||b.mode)),
        h('label',{class:'chk'},sw,' ให้บอทตอบเรื่องสินค้า ขนาด ราคา ระหว่างที่แอดมินเข้าเวรด้วย'),
        h('div',{class:'meta'},['test','on'].includes(b.mode)?'แอดมินทุกคนเปิดปิดได้ • ปิดอยู่: เมื่อมีแอดมินเข้าเวร บอทไม่ส่งเอง แค่เสนอคำตอบในแอป Mac'
          :'ตอนนี้บอทไม่ส่งถึงลูกค้าเอง สวิตช์นี้มีผลเมื่อเจ้าของร้านเปิดบอท (โหมดทดสอบหรือเปิดทุกแชท)'),
        h('button',{type:'button',class:'sumbtn',onclick:()=>openBotSettings(loadBot)},'⚙︎ ตั้งค่าแชทบอท ต้นทุน และข้อความที่บอทตอบ ›'));
    }catch(e){bot.replaceChildren(h('b',null,'แชทบอท'),h('div',{class:'note err'},e.message),h('button',{type:'button',class:'linkbtn',onclick:loadBot},'ลองใหม่'))}
  };
  const s=S.session;
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'ตั้งค่า')),menuTabs('settings'),
    h('div',{class:'ordersbody full'},quota,bot,
      h('div',{class:'ocard'},h('b',null,'แจ้งเตือน'),h('button',{type:'button',class:'sumbtn',onclick:openPushSheet},'🔔 ตั้งค่าแจ้งเตือนบนเครื่องนี้')),
      h('div',{class:'ocard'},h('b',null,'บัญชี'),h('div',{class:'kv'},h('span',null,'ชื่อ'),h('b',null,s.name||s.id)),h('div',{class:'kv'},h('span',null,'เวอร์ชันแอป'),h('b',null,'v'+RUNNING)),
        h('button',{type:'button',class:'menuitem danger',onclick:()=>{if(confirm('ออกจากระบบ?'))logout(false)}},'ออกจากระบบ')),
      h('div',{class:'ocard'},h('b',null,'โปรไฟล์และรหัสผ่าน'),h('button',{type:'button',class:'sumbtn',onclick:()=>openMyProfile(()=>{if(S.ph==='settings')openSettings()})},'👤 โปรไฟล์ เปลี่ยนรหัสผ่าน และเวลาออกเวร ›')),
      h('div',{class:'ocard'},h('b',null,'ร้าน'),h('button',{type:'button',class:'sumbtn',onclick:()=>openShopSettings()},
        s.role==='owner'?'🏪 วันผลิต มัดจำ สรุปราคา จัดส่ง วันหยุด ข้อความลัด แท็ก ›':'🏪 วันผลิต มัดจำ และข้อความสรุปราคา ›')),
      s.role==='owner'?h('div',{class:'ocard'},h('b',null,'ผู้ใช้และแอดมิน'),h('button',{type:'button',class:'sumbtn',onclick:()=>openShopUsers()},'👥 สิทธิ์ บัญชีร้าน Inbox และเพิ่มผู้ใช้ ›')):null,
      h('div',{class:'meta'},'การดึงข้อความจาก LINE OA Manager สถานะระบบ และอัปเดตแอป อยู่ในแอป Mac')));
  loadQuota();loadBot();
}

// ---- orders workspace (list, search, detail, status moves)
const ORDER_FILTERS=[['open','เปิดอยู่'],['all','ทั้งหมด'],['inquiry','รอคอนเฟิร์ม'],['confirmed','คอนเฟิร์มแล้ว'],['designing','ออกแบบ'],['design_approved','อนุมัติแบบ'],['in_production','ผลิต'],['ready_to_ship','พร้อมส่ง'],['shipped','ส่งแล้ว'],['done','เสร็จ'],['cancelled','ยกเลิก']];
const CHANNEL={line:'LINE',tiktok:'TikTok',ig:'IG'};
function openOrdersTab(){
  S.ord={q:'',status:'open',rows:[],total:0,page:1,loading:false,view:'list',timer:null};
  listEls=null;drawOrders();loadOrders(true);
}
function closeOrdersTab(){S.ord=null;renderList();poll(true)}
function drawOrders(){
  const o=S.ord;if(!o)return;
  const search=h('input',{type:'search',placeholder:'ค้นหาเลขออเดอร์ ชื่อ หรือเบอร์โทร',value:o.q,oninput:e=>{o.q=e.target.value;clearTimeout(o.timer);o.timer=setTimeout(()=>loadOrders(true),400)}});
  const chips=h('div',{class:'tabs scroll'},ORDER_FILTERS.map(([k,t])=>h('button',{type:'button',class:o.status===k?'on':'','data-k':k,onclick:()=>{o.status=k;for(const b of chips.children)b.classList.toggle('on',b.dataset.k===k);loadOrders(true)}},t)));
  o.listEl=h('div',{class:'list'});pullRefresh(o.listEl,()=>loadOrders(true));
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'รายการออเดอร์',h('small',{id:'ordcount'},'')),h('button',{type:'button',class:'barbtn',onclick:()=>openNewOrder()},'+ ออเดอร์ใหม่')),menuTabs('orders'),
    chips,h('div',{class:'search'},search),o.listEl);
  fillOrders();
}
async function loadOrders(reset){
  const o=S.ord;if(!o||o.loading&&!reset)return;
  if(reset){o.page=1;o.rows=[]}
  o.loading=true;fillOrders();
  const mine=o;
  try{
    const r=await rpc('inbox_order_list',{p_query:o.q.trim(),p_status:o.status,p_channel:'all',p_page:o.page,p_sort:'needed',p_desc:true});
    if(S.ord!==mine)return;
    if(reset)o.rows=[];
    o.rows.push(...r.rows);o.total=r.total;o.error='';
  }catch(e){if(S.ord===mine)o.error=e.message}
  if(S.ord===mine){o.loading=false;fillOrders()}
}
function fillOrders(){
  const o=S.ord;if(!o||!o.listEl||o.view!=='list')return;
  const cnt=document.getElementById('ordcount');if(cnt)cnt.textContent=o.total?o.total+' รายการ':'';
  const nodes=o.rows.map(orderRow);
  if(o.error)nodes.unshift(h('div',{class:'note err'},o.error));
  if(o.loading)nodes.push(...skel(o.rows.length?2:6));
  else if(!o.rows.length&&!o.error)nodes.push(h('div',{class:'empty'},o.q.trim()?'ไม่พบออเดอร์ที่ตรงกับ “'+o.q.trim()+'”':'ไม่มีออเดอร์ในสถานะนี้ ลองเลือก ทั้งหมด'));
  else if(o.rows.length<o.total)nodes.push(h('button',{type:'button',class:'older',style:'margin:12px auto;display:block',onclick:()=>{o.page++;loadOrders(false)}},'โหลดเพิ่ม'));
  o.listEl.replaceChildren(...nodes);
}

// How soon the order must ship, in shop days: overdue and today in red, the next three days in amber.
function daysLeft(v){if(!v)return null;const t=Date.parse(String(v).slice(0,10)+'T00:00:00+07:00');if(isNaN(t))return null;
  const today=Date.parse(new Date().toLocaleDateString('en-CA',{timeZone:tz})+'T00:00:00+07:00');return Math.round((t-today)/864e5)}
function dueChip(v,status){
  if(['shipped','done','cancelled'].includes(status))return null;
  const n=daysLeft(v);if(n==null)return null;
  const t=n<0?'เลยกำหนด '+(-n)+' วัน':n===0?'ส่งวันนี้':n===1?'ส่งพรุ่งนี้':'อีก '+n+' วัน';
  return h('span',{class:'due '+(n<=0?'late':n<=3?'soon':'')},t);
}
function orderRow(r){
  return h('button',{type:'button',class:'row orow'+(r.status==='cancelled'?' cancelled':''),onclick:()=>openOrderDetail(r.id)},
    h('div',{class:'rowmain'},
      h('div',{class:'rowtop'},h('div',{class:'ono'},r.order_no),h('div',{class:'oamt'},baht(r.total))),
      h('div',{class:'ocust'},r.customer_name||'ไม่มีชื่อลูกค้า',r.source_channel?h('span',{class:'chan'},CHANNEL[r.source_channel]||r.source_channel):null),
      h('div',{class:'rowbottom'},dueChip(r.needed_by_date,r.status),r.status==='cancelled'?h('span',{class:'chip cancel'},'ยกเลิกแล้ว'):h('span',{class:'chip'},STATUS[r.status]||r.status),r.status==='cancelled'?null:h('span',{class:'chip'+(r.payment_status==='paid'?' paid':' wait')},PAY[r.payment_status]||'ยังไม่ชำระ'))));
}
// The chat's "ออเดอร์" button: the same order screens as รายการออเดอร์, for the orders linked to this chat.
async function openChatOrders(){
  const chat=S.open;if(!chat)return;
  S.ord={fromChat:chat,view:'chatlist',rows:[],total:0,q:'',status:'all'};
  const o=S.ord;
  const list=h('div',{class:'list'},...skel(3));
  const backToChat=()=>{S.ord=null;if(S.chat){buildChat();drawMessages(true)}else openChat(chat)};
  o.backToChat=backToChat;
  nav.push(backToChat,null);
  o.showList=()=>{o.view='chatlist';root.replaceChildren(h('div',{class:'bar'},h('button',{type:'button',class:'back','aria-label':'กลับ',onclick:()=>nav.back(backToChat)},'‹'),h('h1',null,'ออเดอร์ของแชทนี้',h('small',null,(conv(chat)||{}).customer||'')),h('button',{type:'button','aria-label':'สร้างออเดอร์',onclick:chooseChatOrder},'＋ สร้างออเดอร์')),list)};
  o.showList();
  try{
    const rows=await rpc('inbox_linked_orders',{p_conversation:chat});
    if(S.ord!==o)return;
    o.chatRows=rows;
    if(rows.length===1){openOrderDetail(rows[0].id);return}
    list.replaceChildren(...(rows.length?rows.map(orderRow):[h('div',{class:'empty'},'ยังไม่มีออเดอร์ที่ผูกกับแชทนี้')]));
  }catch(e){list.replaceChildren(h('div',{class:'empty'},e.message))}
}
async function openOrderDetail(id){
  const o=S.ord;if(!o)return;o.view='detail';
  const toList=()=>{o.view='list';drawOrders();fillOrders();loadOrders(true)};
  if(!o.fromChat)nav.push(toList,null);else if(o.chatRows&&o.chatRows.length>1)nav.push(()=>o.showList(),null);
  const body=h('div',{class:'ordersbody full'},h('div',{class:'empty'},'กำลังโหลด…'));
  root.replaceChildren(h('div',{class:'bar'},h('button',{type:'button',class:'back','aria-label':'กลับ',onclick:()=>{if(o.fromChat){if(o.chatRows&&o.chatRows.length>1)nav.back(()=>o.showList());else nav.back(o.backToChat);return}nav.back(toList)}},'‹'),h('h1',null,'ออเดอร์'),o.fromChat?h('button',{type:'button','aria-label':'สร้างออเดอร์',onclick:chooseChatOrder},'＋ สร้างออเดอร์'):null),body);
  async function draw(){
    try{
      const [d,opt]=await Promise.all([rpc('inbox_order_detail',{p_order:id}),rpc('inbox_order_status_options',{p_order:id})]);
      if(S.ord!==o||o.view!=='detail')return;
      const nodes=[orderHero(d,opt),orderCard(d,true)];
      nodes.push(discountBlock(d,draw));
      if(itemsEditable(d))nodes.push(h('button',{type:'button',class:'sumbtn',onclick:()=>openItemsEditor(d,draw)},'แก้รายการและส่วนลด'));
      nodes.push(timelineBlock(d,draw));
      if(d.priority&&d.priority!=='normal')nodes.push(h('div',{class:'ocard'},h('div',{class:'kv'},h('span',null,'ความสำคัญ'),h('b',null,d.priority==='rush'?'งานเร่ง':d.priority))));
      nodes.push(statusBlock(d,opt,draw,o.fromChat&&d.status==='inquiry'&&S.chat?()=>confirmOrderSheet(d,draw):null));
      nodes.push(paymentBlock(d,draw));
      nodes.push(shippingBlock(d,draw));
      nodes.push(artworkBlock(d,draw));
      nodes.push(trackingLinkBlock(d));
      nodes.push(documentsBlock(d));
      if(!o.fromChat&&d.conversation_id&&conv(d.conversation_id))nodes.push(h('button',{type:'button',class:'menuitem',onclick:()=>{S.ord=null;openChat(d.conversation_id)}},'💬 เปิดแชทลูกค้า'));
      body.replaceChildren(...nodes.filter(Boolean));
    }catch(e){body.replaceChildren(h('div',{class:'empty'},e.message))}
  }
  draw();
}
function statusBlock(d,opt,redraw,confirmOrder){
  const box=h('div',{class:'ocard'},h('b',null,'สถานะงาน: '+(opt.status_label||STATUS[d.status])));
  const msg=h('div',{class:'note err',style:'display:none'});
  const move=async(to,label,reason)=>{
    if(!confirm((to==='cancelled'?'ยกเลิก ':'เปลี่ยน ')+d.order_no+(to==='cancelled'?'?':' เป็น '+label+'?')))return;
    try{await rpc('inbox_set_order_status',{p_order:d.id,p_expected:opt.status,p_to:to,p_reason:reason||null});toast('เปลี่ยนสถานะแล้ว');redraw()}
    catch(e){msg.textContent=e.message;msg.style.display='';redraw&&setTimeout(()=>{},0)}
  };
  // An inquiry opened from its chat is confirmed with the plan check (ยืนยันสั่งงาน), in place of a plain status move.
  if(confirmOrder)box.append(h('button',{type:'button',class:'primary',onclick:confirmOrder},'ยืนยันสั่งงาน…'));
  else if(opt.next){const b=h('button',{type:'button',class:'primary',disabled:opt.next_blockers.length>0,onclick:()=>move(opt.next,opt.next_label)},'เปลี่ยนเป็น '+opt.next_label);box.append(b);
    if(opt.next_blockers.length)box.append(h('div',{class:'note'},h('b',null,'ยังขาดก่อนไปขั้นถัดไป'),h('ul',{class:'blockers'},opt.next_blockers.map(x=>h('li',null,x)))))}
  if(opt.can_restore){if(opt.cancel_reason)box.append(h('div',{class:'meta'},'เหตุผลที่ยกเลิก: '+opt.cancel_reason));box.append(h('button',{type:'button',class:'primary',onclick:()=>move('confirmed','คอนเฟิร์มแล้ว')},'กลับมาใช้งาน (คอนเฟิร์มแล้ว)'))}
  const links=h('div',{class:'linkrow'});box.append(links);
  if(opt.previous)links.append(h('button',{type:'button',class:'linkbtn',disabled:opt.previous_blockers.length>0,onclick:()=>move(opt.previous,opt.previous_label)},'ย้อนเป็น '+opt.previous_label));
  if(opt.can_cancel)links.append(h('button',{type:'button',class:'linkbtn danger',onclick:()=>{const r=prompt('เหตุผลที่ยกเลิก (จำเป็น)');if(r&&r.trim())move('cancelled','ยกเลิก',r.trim().slice(0,500))}},'ยกเลิกงาน…'));
  box.append(msg);return box;
}

// ---- editing an order on the phone (same server rules as the Mac app's order panel)
const itemsEditable=d=>!['shipped','done','cancelled'].includes(d.status);
// Discount line label and, above the admin limit, the approval bar (the owner approves or removes it).
function discountBlock(d,redraw){
  if(!(d.discount_needs_approval===true))return null;
  const owner=d.my_role==='owner';
  const box=h('div',{class:'note err'},h('b',null,'ส่วนลดเกินสิทธิ์แอดมิน — '+(owner?'รอคุณอนุมัติ':'รอ Owner อนุมัติ')));
  if(owner){
    const decide=async approve=>{
      if(!approve&&!confirm('ตัดส่วนลด '+money2(d.discount_amount)+' บาทออก ยอดรวมจะกลับเป็น '+money2(Number(d.subtotal||0)+Number(d.shipping_fee||0)+Number(d.rush_fee||0))+' บาท?'))return;
      try{await rpc('inbox_decide_order_discount',{p_order:d.id,p_decision:approve?'approve':'reject'});toast(approve?'อนุมัติส่วนลดแล้ว':'ตัดส่วนลดออกแล้ว — คิดราคาเต็ม');redraw()}
      catch(e){toast(e.message)}
    };
    box.append(h('div',{class:'linkrow'},h('button',{type:'button',class:'primary small',onclick:()=>decide(true)},'อนุมัติ'),h('button',{type:'button',class:'linkbtn danger',onclick:()=>decide(false)},'ไม่อนุมัติ')));
  }
  return box;
}
function discountLabel(d){
  let t='ส่วนลด';
  if(d.discount_type==='percent'&&d.discount_value)t+=' '+money2(d.discount_value)+'%';
  if(d.discount_reason)t+=' ('+d.discount_reason+')';
  return t;
}
// Edit an order's items and its discount: catalog lines priced by the shop table, or custom lines with the admin's
// price. The server prices again and recomputes discount and totals (inbox_update_order_items, migration 040).
async function openItemsEditor(d,redraw){
  const layer=h('div',{class:'overlay viewer filelayer'});
  const body=h('div',{class:'ordersbody full'},h('div',{class:'empty'},'กำลังโหลดรายการ…'));
  layer.append(h('div',{class:'pickhead'},h('b',null,'แก้รายการและส่วนลด '+d.order_no),closeBtn(()=>layer.remove(),true)),body);
  document.body.append(layer);
  let detail,catalog,reasons=[];
  try{
    [detail,catalog]=await Promise.all([rpc('inbox_order_items',{p_order:d.id}),rpc('inbox_draft_catalog',{})]);
    reasons=((await rpc('inbox_quick_texts',{}).catch(()=>({}))).discount_reasons)||[];
  }catch(e){body.replaceChildren(h('div',{class:'empty'},e.message));return}
  const byId=new Map(catalog.map(z=>[z.id,z]));
  // Catalog lines show today's table price (the server prices them again); custom lines keep their own price.
  const lines=detail.items.map(i=>{
    const custom=!i.size_id||i.is_custom,z=!custom&&byId.get(i.size_id);
    return custom?{custom:true,product:i.product_name,size:i.size_label,price:Number(i.unit_price),quantity:i.quantity}
      :{size_id:i.size_id,product:i.product_name,size:i.size_label,price:Number(z?z.price:i.unit_price),quantity:i.quantity};
  });
  const types=[...new Set(catalog.map(z=>z.product))];
  const typeSel=h('select',null,[h('option',{value:''},'เลือกประเภทสินค้า'),...types.map(t=>h('option',{value:t},t))]);
  const sizeSel=h('select',{disabled:true},[h('option',{value:''},'เลือกขนาด')]);
  typeSel.onchange=()=>{const l=catalog.filter(z=>z.product===typeSel.value);
    sizeSel.replaceChildren(h('option',{value:''},l.length?'เลือกขนาด':'เลือกประเภทสินค้าก่อน'),...l.map(z=>h('option',{value:z.id},z.size+' · '+money2(z.price)+' บาท')));sizeSel.disabled=!l.length};
  const qty=h('input',{type:'number',inputmode:'numeric',min:'1',max:'999',value:'1'});
  const custom=h('input',{type:'checkbox'});
  const cSize=h('input',{type:'text',placeholder:'ขนาดพิเศษ (เช่น 80×200 ซม.)'}),cPrice=h('input',{type:'number',inputmode:'decimal',placeholder:'ราคาต่อชิ้น (บาท)'});
  const customBox=h('div',{style:'display:none;gap:8px;flex-direction:column'},cSize,cPrice);
  custom.onchange=()=>{customBox.style.display=custom.checked?'flex':'none';sizeSel.style.display=custom.checked?'none':''};
  const startType=d.discount_type||(Number(d.discount_amount)>0?'amount':'none');
  const dType=h('select',null,[['none','ไม่มีส่วนลด'],['percent','ส่วนลด %'],['amount','ส่วนลดเป็นเงิน']].map(([v,t])=>h('option',{value:v},t)));dType.value=startType;
  const dVal=h('input',{type:'number',inputmode:'decimal',placeholder:'ค่าส่วนลด'});if(Number(d.discount_value)>0)dVal.value=String(d.discount_value);
  const dReason=h('input',{type:'text',placeholder:'เหตุผลส่วนลด',list:'ereasons'});dReason.value=d.discount_reason||'';
  const start=[dType.value,dVal.value,dReason.value].join('|');
  const list=h('div',{class:'items'}),totalEl=h('div',{class:'kv'}),dNote=h('div',{class:'meta'});
  const err=h('div',{class:'note err',style:'display:none'});
  const itemsTotal=()=>lines.reduce((n,l)=>n+l.price*l.quantity,0);
  const dNum=()=>Number(dVal.value||0);
  const dAmount=()=>dType.value==='percent'?Math.round(itemsTotal()*Math.min(Math.max(dNum(),0),100))/100:dType.value==='amount'?Math.min(Math.max(dNum(),0),itemsTotal()):0;
  const redrawLines=()=>{
    list.replaceChildren(...(lines.length?lines.map((l,i)=>{
      const q=h('input',{type:'number',inputmode:'numeric',min:'1',max:'999',value:String(l.quantity),class:'qtyin','aria-label':'จำนวน '+l.product});
      q.oninput=()=>{const n=Number(q.value);if(Number.isInteger(n)&&n>=1&&n<=999){l.quantity=n;sums()}};
      const rm=closeBtn(()=>{lines.splice(i,1);redrawLines()});rm.setAttribute('aria-label','ลบรายการนี้');if(lines.length<2)rm.disabled=true;
      return h('div',{class:'item edit'},h('span',null,l.product+' '+l.size+(l.custom?' (ขนาดพิเศษ)':'')),h('span',{class:'itemctl'},'×',q,h('b',{class:'lt'},baht(l.price*l.quantity)),rm));
    }):[h('div',{class:'meta'},'ต้องมีสินค้าอย่างน้อย 1 รายการ')]));
    sums();
  };
  const sums=()=>{
    list.querySelectorAll('.item').forEach((row,i)=>{const b=row.querySelector('.lt');if(b&&lines[i])b.textContent=baht(lines[i].price*lines[i].quantity)});
    totalEl.replaceChildren(h('span',null,'รวมก่อนส่วนลด'),h('b',null,baht(itemsTotal())));
    dNote.textContent=dAmount()>0?'ส่วนลด '+baht(dAmount())+' (ระบบคิดใหม่ตอนบันทึก)':'';
  };
  dType.onchange=sums;dVal.oninput=sums;
  const add=h('button',{type:'button',class:'sumbtn'},'เพิ่มรายการ');
  add.onclick=()=>{
    err.style.display='none';const q=Number(qty.value);
    const fail=t=>{err.textContent=t;err.style.display=''};
    if(!Number.isInteger(q)||q<1||q>999)return fail('จำนวนต้องเป็นเลข 1-999');
    if(lines.length>=50)return fail('ใส่ได้ไม่เกิน 50 รายการ');
    if(custom.checked){const price=Number(cPrice.value);
      if(!typeSel.value||!cSize.value.trim()||cPrice.value===''||!(price>=0&&price<=1e6))return fail('เลือกประเภทสินค้า และกรอกขนาดกับราคาให้ครบ');
      lines.push({custom:true,product:typeSel.value,size:cSize.value.trim(),price,quantity:q});cSize.value=cPrice.value='';
    }else{const z=byId.get(sizeSel.value);if(!z)return fail(typeSel.value?'เลือกขนาดก่อน':'เลือกประเภทสินค้าและขนาดก่อน');
      lines.push({size_id:z.id,product:z.product,size:z.size,price:Number(z.price),quantity:q});sizeSel.value=''}
    qty.value='1';redrawLines();
  };
  const save=h('button',{type:'button',class:'primary'},'บันทึกรายการ');
  save.onclick=async()=>{
    err.style.display='none';const fail=t=>{err.textContent=t;err.style.display='';save.disabled=false;save.textContent='บันทึกรายการ'};
    if(!lines.length)return fail('ต้องมีสินค้าอย่างน้อย 1 รายการ');
    if(lines.some(l=>!(Number.isInteger(l.quantity)&&l.quantity>=1&&l.quantity<=999)))return fail('จำนวนต้องเป็นเลข 1-999');
    if(dType.value!=='none'&&dVal.value!==''&&isNaN(Number(dVal.value)))return fail('ใส่ตัวเลขส่วนลด');
    if(dType.value==='percent'&&dNum()>100)return fail('ส่วนลดไม่เกิน 100%');
    if(dAmount()>0&&!dReason.value.trim())return fail('ใส่เหตุผลส่วนลด');
    save.disabled=true;save.textContent='กำลังบันทึก…';
    try{
      const rows=lines.map(l=>l.custom?{product_name:l.product,size_label:l.size,quantity:l.quantity,unit_price:l.price}:{size_id:l.size_id,quantity:l.quantity});
      const r=await rpc('inbox_update_order_items',{p_order:detail.order_id,p_expected_items:detail.items.map(i=>i.id),p_items:rows});
      let total=r.total,waiting=false;
      if([dType.value,dVal.value,dReason.value].join('|')!==start){
        const t=dNum()>0?dType.value:'none';
        const x=await rpc('inbox_set_order_discount',{p_order:detail.order_id,p_type:t,p_value:t==='none'?0:dNum(),p_reason:t==='none'?null:dReason.value.trim(),p_expected_total:r.total});
        total=x.total;waiting=x.discount_needs_approval;
      }
      layer.remove();toast('บันทึกรายการของ '+r.order_no+' แล้ว • ยอดรวม '+money2(total)+' บาท'+(waiting?' • ส่วนลดรอเจ้าของร้านอนุมัติ':''));redraw();
    }catch(e){fail('แก้รายการสินค้าไม่สำเร็จ: '+e.message)}
  };
  const fld=(t,el)=>h('label',{class:'fld'},h('span',null,t),el);
  body.replaceChildren(
    h('div',{class:'ocard'},h('b',null,'รายการสินค้า'),list,totalEl),
    h('div',{class:'ocard'},h('b',null,'เพิ่มสินค้า'),fld('ประเภท',typeSel),fld('ขนาด',sizeSel),customBox,h('label',{class:'chk'},custom,' ขนาดพิเศษ (กำหนดราคาเอง)'),fld('จำนวน',qty),add),
    h('div',{class:'ocard'},h('b',null,'ส่วนลด'),dType,dVal,dReason,h('datalist',{id:'ereasons'},reasons.map(x=>h('option',{value:x}))),dNote),
    h('div',{class:'meta'},'ราคาในรายการเป็นราคาก่อนส่วนลด ระบบคิดส่วนลดตามจำนวน และส่วนลดของออเดอร์ใหม่เมื่อบันทึก'),
    err,save);
  redrawLines();
}
// ลิงก์ติดตามลูกค้า: a read-only page where the customer sees status, timeline, amounts and the tracking number.
function trackingLinkBlock(d){
  const box=h('div',{class:'ocard'},h('b',null,'ลิงก์ติดตามลูกค้า'),h('div',{class:'meta'},'กำลังโหลด…'));
  const url=t=>'https://standbyy.vercel.app/track/'+t;
  const draw=link=>{
    const kids=[h('b',null,'ลิงก์ติดตามลูกค้า')];
    if(link&&link.token&&link.id){
      const u=url(link.token);
      kids.push(h('div',{class:'linkbox'},u),
        h('button',{type:'button',class:'primary',onclick:async()=>{
          try{await navigator.clipboard.writeText(u);toast('ก็อปลิงก์ลูกค้าแล้ว — วางในแชทได้เลย')}
          catch(e){if(navigator.share)navigator.share({url:u}).catch(()=>{});else toast('คัดลอกไม่ได้')}}},'ก็อปส่งลูกค้า'),
        h('div',{class:'linkrow'},h('a',{class:'linkbtn',href:u,target:'_blank',rel:'noopener noreferrer'},'ดูแบบที่ลูกค้าเห็น'),
          h('button',{type:'button',class:'linkbtn danger',onclick:async()=>{
            if(!confirm('ยกเลิกลิงก์ติดตาม? ลิงก์เดิมจะเปิดไม่ได้ทันที'))return;
            try{draw(await rpc('inbox_revoke_tracking_link',{p_order:d.id,p_link:link.id}));toast('ยกเลิกลิงก์แล้ว')}catch(e){toast(e.message)}}},'ยกเลิกลิงก์')),
        h('div',{class:'meta'},(link.view_count>0?'ลูกค้าเปิดดูแล้ว '+link.view_count+' ครั้ง':'ลูกค้ายังไม่เคยเปิดดู')+(link.revoked>0?' · ยกเลิกไปแล้ว '+link.revoked+' ลิงก์':'')));
    }else{
      const b=h('button',{type:'button',class:'primary',disabled:d.status==='cancelled'||!link,onclick:async()=>{
        b.disabled=true;b.textContent='กำลังสร้าง…';
        try{draw(await rpc('inbox_create_tracking_link',{p_order:d.id}))}catch(e){toast(e.message);b.disabled=false;b.textContent='สร้างลิงก์ติดตาม'}}},'สร้างลิงก์ติดตาม');
      kids.push(h('div',{class:'meta'},'สร้างลิงก์ให้ลูกค้ากดดูสถานะเองได้ ไม่ต้องสมัคร — ลูกค้าเห็นสถานะ ไทม์ไลน์ ยอดเงิน และเลขพัสดุ แต่แก้อะไรไม่ได้'),b);
    }
    box.replaceChildren(...kids);
  };
  rpc('inbox_order_tracking',{p_order:d.id}).then(draw).catch(e=>box.replaceChildren(h('b',null,'ลิงก์ติดตามลูกค้า'),h('div',{class:'note err'},e.message)));
  return box;
}
// ---- Artwork (inbox_order_artwork / inbox_artwork_change, migration 039): versions with thumbnails, status buttons,
// approve all, delete before production, upload pictures or PDF up to 25 MB. Rules live in SQL, as on the Mac.
const ART_STATUS={draft:'ร่าง',awaiting_customer:'รอลูกค้าตอบ',approved:'อนุมัติแล้ว',rejected:'ไม่ผ่าน'};
const ART_MAX=25*1024*1024;
const artBlobs=new Map();
async function artworkBlob(path){
  if(artBlobs.has(path))return artBlobs.get(path);
  const p=authed(async()=>{
    const r=await fetch(SB+'/storage/v1/object/authenticated/artwork/'+path.split('/').map(encodeURIComponent).join('/'),{headers:{apikey:S.session.publicKey,Authorization:'Bearer '+S.session.token},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
    if(!r.ok)throw new ApiError(r.status,'โหลดไฟล์ไม่สำเร็จ');return r.blob();
  });
  artBlobs.set(path,p);p.catch(()=>artBlobs.delete(path));return p;
}
function artworkBlock(d,redraw){
  const box=h('div',{class:'ocard'},h('b',null,'Artwork'),h('div',{class:'meta'},'กำลังโหลด…'));
  const file=h('input',{type:'file',accept:'image/*,application/pdf',multiple:true,style:'display:none'});
  let art=null,busy=false;
  const err=h('div',{class:'note err',style:'display:none'});
  const fail=t=>{err.textContent=t;err.style.display=''};
  async function run(action,args){
    if(busy)return;busy=true;err.style.display='none';
    try{await rpc('inbox_artwork_change',Object.assign({p_action:action,p_order:null,p_artwork:null,p_path:null,p_status:null,p_comment:null},args));await load()}
    catch(e){fail(e.message)}finally{busy=false}
  }
  file.onchange=async()=>{
    const fs=[...file.files];file.value='';if(!fs.length||busy||!art)return;
    busy=true;err.style.display='none';
    const big=fs.filter(f=>f.size>ART_MAX).map(f=>f.name);
    try{
      for(const f of fs){
        if(f.size>ART_MAX)continue;
        const isPdf=f.type==='application/pdf'||/\.pdf$/i.test(f.name);
        const ext=isPdf?'pdf':((f.name.split('.').pop()||'').toLowerCase().replace(/[^a-z0-9]/g,'').slice(0,5)||'png');
        const path=art.order_id.toLowerCase()+'/'+uuid()+'.'+ext;
        await authed(async()=>{
          const r=await fetch(SB+'/storage/v1/object/artwork/'+path,{method:'POST',headers:{apikey:S.session.publicKey,Authorization:'Bearer '+S.session.token,'Content-Type':f.type||(isPdf?'application/pdf':'image/'+ext),'x-upsert':'false'},body:f,credentials:'omit',referrerPolicy:'no-referrer'});
          if(!r.ok)throw new ApiError(r.status,'อัปโหลด artwork ไม่สำเร็จ กรุณาลองใหม่');
        });
        await rpc('inbox_artwork_change',{p_action:'add',p_order:art.order_id,p_artwork:null,p_path:path,p_status:null,p_comment:null});
      }
      toast('เพิ่ม artwork แล้ว');
    }catch(e){fail(e.message)}finally{busy=false;await load()}
    if(big.length)fail('ไฟล์ใหญ่เกิน 25MB: '+big.join(', '));
  };
  function row(v){
    const isPdf=/\.pdf$/i.test(v.file_url),isLink=/^https?:\/\//i.test(v.file_url);
    const thumb=h('button',{type:'button',class:'artthumb','aria-label':'เปิด artwork v'+v.version},isPdf?'PDF':isLink?'ลิงก์':'');
    if(!isPdf&&!isLink)artworkBlob(v.file_url).then(b=>{thumb.replaceChildren(h('img',{src:URL.createObjectURL(b),alt:''}))}).catch(()=>{thumb.textContent='รูป'});
    thumb.onclick=async()=>{
      if(isLink){window.open(v.file_url,'_blank','noopener');return}
      try{const b=await artworkBlob(v.file_url);
        if(isPdf)fileSheet({file_name:d.order_no+'-artwork-v'+v.version+'.pdf'},b);else viewPic(URL.createObjectURL(b))}
      catch(e){fail(e.message)}
    };
    const editable=art.status!=='cancelled';
    const btn=(t,fn,cls)=>h('button',{type:'button',class:'fchip'+(cls?' '+cls:''),onclick:fn},t);
    const acts=[];
    if(editable&&v.status!=='superseded'){
      if(v.status==='draft')acts.push(btn('ส่งให้ลูกค้าแล้ว',()=>run('status',{p_artwork:v.id,p_status:'awaiting_customer'})));
      if(v.status!=='approved')acts.push(btn('อนุมัติ',()=>run('status',{p_artwork:v.id,p_status:'approved'})));
      if(v.status!=='rejected'&&v.status!=='approved')acts.push(btn('ไม่ผ่าน…',()=>{const c=prompt('artwork v'+v.version+' ไม่ผ่าน — ความเห็นลูกค้า (ไม่บังคับ)','');if(c===null)return;run('status',{p_artwork:v.id,p_status:'rejected',p_comment:c.slice(0,1000)})}));
      if(v.status!=='draft')acts.push(btn('กลับเป็นร่าง',()=>run('status',{p_artwork:v.id,p_status:'draft'})));
    }
    if(editable&&!art.locked)acts.push(btn('ลบ',()=>{if(confirm('ลบ artwork v'+v.version+'? ลบได้เฉพาะก่อนเข้าผลิต'))run('delete',{p_artwork:v.id})},'danger'));
    const st=ART_STATUS[v.status]||'ถูกแทนแล้ว';
    return h('div',{class:'artrow'},thumb,h('div',{class:'artinfo'},
      h('div',null,h('b',null,'v'+v.version),' ',h('span',{class:'artst '+v.status},st)),
      v.customer_comment?h('div',{class:'meta'},v.customer_comment):null,
      acts.length?h('div',{class:'fwrap'},acts):editable&&art.locked?h('div',{class:'meta'},'🔒 เข้าผลิตแล้ว ลบไม่ได้ ถ้าต้องลบ ให้ย้อนสถานะก่อน'):null));
  }
  function draw(){
    const kids=[h('div',{class:'otop'},h('b',null,'Artwork'),h('span',{class:'meta'},art.active===0?'ยังไม่มี':'อนุมัติ '+art.approved+'/'+art.active))];
    if(!art.versions.length)kids.push(h('div',{class:'meta'},'ยังไม่มี artwork'));
    kids.push(...art.versions.map(row));
    if(art.status!=='cancelled'){
      kids.push(h('div',{class:'linkrow'},h('button',{type:'button',class:'sumbtn',onclick:()=>{if(!busy)file.click()}},'เพิ่มรูปหรือ PDF'),
        art.versions.some(v=>!['approved','superseded'].includes(v.status))?h('button',{type:'button',class:'linkbtn',onclick:()=>run('approve_all',{p_order:art.order_id})},'อนุมัติทั้งหมด'):null),
        h('div',{class:'meta'},'ไม่เกิน 25MB ต่อไฟล์'));
    }
    kids.push(err,file);box.replaceChildren(...kids);
  }
  async function load(){
    try{art=await rpc('inbox_order_artwork',{p_order:d.id});draw()}
    catch(e){box.replaceChildren(h('b',null,'Artwork'),h('div',{class:'note err'},e.message))}
  }
  load();
  return box;
}
// ---- Timeline: planned อนุมัติแบบ / วันส่งของ and the use date can be moved (inbox_order_move_milestone, checked on
// the server); a date that already happened, or a closed order, stays as text. Same rules as the Mac order panel.
const FLOW=['inquiry','confirmed','designing','design_approved','in_production','ready_to_ship','shipped','done'];
function timelineBlock(d,redraw){
  const reached=s=>{const a=FLOW.indexOf(d.status),b=FLOW.indexOf(s);return a>=0&&b>=0&&a>=b};
  const lock=(key,done)=>['done','cancelled'].includes(d.status)?'งานปิดหรือยกเลิกแล้ว แก้วันที่ไม่ได้':key==='needed_by_date'?(d.status==='shipped'?'ส่งออกแล้ว เลื่อนวันใช้งานไม่ได้':null):done?'เกิดขึ้นจริงแล้ว เลื่อนวันไม่ได้':null;
  const day=v=>v?String(v).slice(0,10):'';
  const row=(title,key,done)=>{
    const raw=key?d[key]:null,why=key?lock(key,done):null;
    const dot=h('span',{class:'tdot'+(done?' on':'')+(key==='needed_by_date'?' dia':'')});
    let val;
    if(key&&!why){
      const min=key==='needed_by_date'?todayInput():key==='ship_by_planned'?day(d.design_approved_planned):'';
      const max=key==='needed_by_date'?'':day(key==='design_approved_planned'?(d.ship_by_planned||d.needed_by_date):d.needed_by_date);
      val=h('input',{type:'date',class:'tdate',value:day(raw),min:min||null,max:max||null,'aria-label':'เลื่อนวัน'+title});
      val.onchange=async()=>{
        if(!val.value){val.value=day(raw);return}
        if(val.value===day(raw))return;
        const note=key==='needed_by_date'?'\nระบบจะวางแผนวันอนุมัติแบบและวันส่งของใหม่ให้ (วันที่เกิดขึ้นจริงแล้วไม่เปลี่ยน)':'';
        if(!confirm('เลื่อนวัน'+title+'ของ '+d.order_no+' เป็น '+dateTh(val.value)+'?'+note)){val.value=day(raw);return}
        try{const r=await rpc('inbox_order_move_milestone',{p_order:d.id,p_key:key,p_date:val.value,p_expected:raw||null});
          toast('เลื่อนวัน'+r.label+'ของ '+r.order_no+' เป็น '+dateTh(val.value)+' แล้ว');redraw()}
        catch(e){toast('เลื่อนวันไม่สำเร็จ: '+e.message);val.value=day(raw)}
      };
    }else val=h('b',{title:why||''},raw?dateTh(raw):'—');
    return h('div',{class:'trow'},dot,h('span',{class:'tlabel'},title),val);
  };
  return h('div',{class:'ocard'},h('b',null,'กำหนดการ'),
    row('คอนเฟิร์ม',null,reached('confirmed')),
    row('อนุมัติแบบ','design_approved_planned',reached('design_approved')),
    row('วันส่งของ','ship_by_planned',reached('shipped')),
    row('วันใช้งาน','needed_by_date',d.status==='done'),
    h('div',{class:'meta'},'แตะวันที่เพื่อเลื่อน วันที่เกิดขึ้นจริงแล้วเลื่อนไม่ได้'));
}
// ---- order documents: ใบเสนอราคา / ใบแจ้งหนี้ / ใบเสร็จรับเงิน, the same A4 layout as the Mac app (the shop's Canva
// template, FC Minimal, shop details from inbox_order_document). Drawn on a canvas, saved as a one-page PDF.
const DOC_KINDS={
  quotation:{title:'Quotation',thai:'ใบเสนอราคา',sub:'ใบเสนอราคา',prefix:'QUO',num:'Document No.',signer:'ผู้เสนอราคา'},
  invoice:{title:'Invoice',thai:'ใบแจ้งหนี้',sub:'เอกสารใบแจ้งหนี้',prefix:'INV',num:'Invoice No.',signer:'ผู้รับเงิน'},
  receipt:{title:'Receipt',thai:'ใบเสร็จรับเงิน',sub:'ใบเสร็จรับเงิน',prefix:'REC',num:'Receipt No.',signer:'ผู้รับเงิน'}};
const TH_MONTHS=['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
function docDate(iso){const [y,m,d]=String(iso).slice(0,10).split('-').map(Number);return d+' '+TH_MONTHS[(m||1)-1]+' '+((y||2026)+543)}
const docMoney=n=>Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+'.-';
function docRows(order){
  const rows=(order.items||[]).map(i=>({detail:i.product+(i.size?' ขนาด '+i.size:''),note:i.note||'',qty:i.quantity+' ชิ้น',unit:docMoney(i.unit_price),total:Number(i.line_total)}));
  const ship={ems:'EMS',grab_normal:'Grab',grab_from_customer:'Grab',pickup:'รับที่ร้าน'}[order.shipping_method]||'';
  if(Number(order.shipping_fee)>0)rows.push({detail:'ค่าจัดส่ง'+(ship?' '+ship:''),note:'',qty:'1',unit:docMoney(order.shipping_fee),total:Number(order.shipping_fee)});
  if(Number(order.rush_fee)>0)rows.push({detail:'ค่างานเร่ง',note:'',qty:'1',unit:docMoney(order.rush_fee),total:Number(order.rush_fee)});
  return rows;
}
// Draws the page at 595 × 842 pt × scale.
function drawDocPage(cv,res,data,f,scale){
  const W=595,H=842,M=34,INK='#1f1a1a',GRAY='#6b6666',WINE='#742923',HEAD='#ededed';
  cv.width=W*scale;cv.height=H*scale;const c=cv.getContext('2d');c.scale(scale,scale);
  c.fillStyle='#fff';c.fillRect(0,0,W,H);
  const F=(size,bold)=>(size*(size>30?1.5:1.25))+'px '+(bold?'FCMinimalBold':'FCMinimal')+',system-ui,sans-serif';
  const txt=(t,x,y,size,o={})=>{c.font=F(size,o.bold);c.fillStyle=o.color||INK;c.textAlign=o.align||'left';c.textBaseline='top';c.fillText(String(t),x,y)};
  const wrap=(t,width,size,bold)=>{c.font=F(size,bold);const out=[];for(const para of String(t||'').split('\n')){let line='';
    for(const ch of [...para]){if(c.measureText(line+ch).width>width&&line){out.push(line);line=ch}else line+=ch}out.push(line)}return out};
  const hline=(x1,x2,y,w,dash)=>{c.strokeStyle=INK;c.lineWidth=w;c.setLineDash(dash||[]);c.beginPath();c.moveTo(x1,y);c.lineTo(x2,y);c.stroke();c.setLineDash([])};
  const vline=(x,y1,y2,w)=>{c.strokeStyle=INK;c.lineWidth=w;c.beginPath();c.moveTo(x,y1);c.lineTo(x,y2);c.stroke()};
  const K=DOC_KINDS[f.kind],shop=data.shop||{},S7=7.6,LH=12;
  c.fillStyle=WINE;c.fillRect(0,0,W,16);c.fillRect(0,H-22,W,22);
  let y=32;
  txt(K.title,M,y-6,36,{bold:true});txt(K.sub,M,y+50,12,{color:WINE});
  if(res&&res.logo){const lw=96,lh=lw*res.logo.height/res.logo.width;c.drawImage(res.logo,W-M-lw,y+4,lw,lh)}
  y+=76;
  // a label with a wrapped value beside it; returns the height used
  const pair=(label,value,x,yy,lw,vw)=>{txt(label,x,yy,S7,{bold:true});const ls=wrap(value||'-',vw,S7);ls.forEach((l,i)=>txt(l,x+lw,yy+i*LH,S7,{color:GRAY}));return Math.max(1,ls.length)*LH+3};
  const rpair=(label,value,yy)=>{txt(label,W-M-200,yy,S7,{bold:true});txt(value||'-',W-M,yy,S7,{color:GRAY,align:'right'});return LH+3};
  const leftW=W-2*M-200-16;
  let ly=y,ry=y;
  ly+=pair('ผู้ออก:',shop.shop_name,M,ly,34,leftW-34);ly+=pair('ที่อยู่:',shop.address,M,ly,34,leftW-34);
  ry+=rpair('เลขประจำตัวผู้เสียภาษี:',shop.tax_id,ry);ry+=rpair('จัดทำโดย:',shop.prepared_by,ry);ry+=rpair('Phone:',shop.phone,ry);ry+=rpair('Email:',shop.email,ry);
  y=Math.max(ly,ry)+10;hline(M,W-M,y,1.2,[1.5,2]);y+=12;
  ly=y;ry=y;
  ly+=pair('ลูกค้า:',f.customer,M,ly,34,leftW-34);ly+=pair('ที่อยู่:',f.address,M,ly,34,leftW-34);
  ry+=rpair('วันที่:',docDate(f.date),ry);ry+=rpair(K.num,f.number,ry);
  y=Math.max(ly,ry)+6;
  y+=pair('เลขประจำตัวผู้เสียภาษี:',f.taxId,M,y,82,W-2*M-82);
  pair('ชื่อผู้ติดต่อ:',f.contact,M,y,82,150);pair('Phone:',f.phone,M+82+150+24,y,28,140);y+=LH+3+12;
  // table
  const cols=[44,233,56,62,40,92],xs=[M];cols.forEach(w=>xs.push(xs[xs.length-1]+w));
  hline(M,W-M,y,1.2);hline(M,W-M,y+2.1,0.6);y+=3;
  c.fillStyle=HEAD;c.fillRect(M,y,W-2*M,26);
  ['ลำดับที่','รายละเอียด','จำนวน','ราคา\nต่อหน่วย','อื่นๆ','รวมเป็นเงิน'].forEach((t,i)=>{const ls=t.split('\n');ls.forEach((l,k)=>txt(l,xs[i]+cols[i]/2,y+13-ls.length*5+k*10,S7,{bold:true,align:'center'}))});
  y+=26;hline(M,W-M,y,0.8);
  const bodyTop=y,bodyH=f.kind==='invoice'?315:335;let ry2=y+6;
  docRows(data.order).forEach((r,n)=>{
    txt(String(n+1).padStart(3,'0'),xs[0]+cols[0]/2,ry2,S7,{align:'center'});
    const ls=wrap(r.detail,cols[1]-8,S7);ls.forEach((l,i)=>txt(l,xs[1]+4,ry2+i*LH,S7));
    let rh=ls.length*LH;
    if(r.note){const ns=wrap(r.note,cols[1]-8,6.5);ns.forEach((l,i)=>txt(l,xs[1]+4,ry2+rh+i*10,6.5,{color:GRAY}));rh+=ns.length*10}
    txt(r.qty,xs[2]+cols[2]/2,ry2,S7,{align:'center'});txt(r.unit,xs[4]-4,ry2,S7,{align:'right'});txt(docMoney(r.total),xs[6]-4,ry2,S7,{align:'right'});
    ry2+=rh+4;
  });
  for(let i=1;i<cols.length;i++)vline(xs[i],bodyTop,bodyTop+bodyH,0.6);
  y=bodyTop+bodyH;hline(M,W-M,y,0.8);
  // summary
  const rowsTotal=docRows(data.order).reduce((n,r)=>n+r.total,0),disc=Number(data.order.discount_amount||0);
  const after=Math.max(0,rowsTotal-disc),wh=f.withholding?Math.round(after*3)/100:0,grand=after-wh;
  const sx=W-M-251;txt('หมายเหตุ:',M,y+6,S7,{bold:true});wrap(f.note,sx-M-10,S7).forEach((l,i)=>txt(l,M,y+6+LH+i*LH,S7,{color:GRAY}));
  const srow=(label,value,bold)=>{const hh=bold?22:18;if(bold){c.fillStyle=HEAD;c.fillRect(sx,y,251,hh)}
    txt(label,sx+150,y+(hh-10)/2,S7,{bold,align:'right'});vline(sx+158,y,y+hh,0.6);txt(value,W-M-8,y+(hh-(bold?12:10))/2,bold?9.5:S7,{bold,align:'right'});y+=hh;
    if(!bold){c.strokeStyle='rgba(31,26,26,.6)';c.lineWidth=0.5;c.beginPath();c.moveTo(sx,y);c.lineTo(W-M,y);c.stroke()}};
  srow('ราคารวมสินค้า (บาท)',docMoney(rowsTotal));
  if(disc>0)srow('ส่วนลด',docMoney(disc));
  if(f.withholding)srow('หัก ณ ที่จ่าย 3%',docMoney(wh));
  srow('จำนวนเงินรวมทั้งสิ้น (บาท)',docMoney(grand),true);
  y+=6;hline(M,W-M,y,1.2);hline(M,W-M,y+2.1,0.6);y+=10;
  // payment
  const py=y;txt('ข้อมูลการชำระเงิน:',M,y,S7,{bold:true});y+=LH+4;
  txt(' - ชื่อบัญชี '+(shop.account_name||''),M,y,S7,{color:GRAY});y+=LH;
  txt(' - '+(shop.bank||'')+' เลขที่บัญชี '+(shop.account_no||''),M,y,S7,{color:GRAY});y+=LH+6;
  const otherOn=(f.kind==='receipt'&&f.payment==='other')||(f.kind==='invoice'&&!!f.due);
  const otherDetail=f.kind==='receipt'&&f.payment==='other'?f.paymentDetail:f.kind==='invoice'&&f.due?'ชำระภายใน '+docDate(f.due)+'\n(โอนเข้าบัญชีที่แจ้งไว้เมื่อครบกำหนด)':'';
  const check=(on,label,detail)=>{c.strokeStyle=INK;c.lineWidth=0.8;c.strokeRect(M,y+1,8,8);
    if(on){c.lineWidth=1.2;c.beginPath();c.moveTo(M+1.5,y+5);c.lineTo(M+3.5,y+7.5);c.lineTo(M+7,y+2.5);c.stroke()}
    txt(label,M+14,y,S7);let dy=y;
    if(detail){wrap(detail,180,S7).forEach(l=>{txt(l,M+58,dy,S7,{color:GRAY});dy+=LH})}
    txt('รายละเอียดเพิ่มเติม',M+58,dy,6.2,{color:GRAY});hline(M+58+62,M+58+182,dy+8,0.6,[1,1.5]);y=dy+LH+1};
  check(f.kind==='receipt'&&f.payment==='cash','เงินสด:','');
  check(f.kind==='receipt'&&f.payment==='transfer','เงินโอน:',f.kind==='receipt'&&f.payment==='transfer'?f.paymentDetail:'');
  check(otherOn,'อื่นๆ',otherDetail);
  const cx=W-M-85;let sy=Math.max(py,y-70);
  txt(K.signer,cx,sy,S7,{align:'center'});hline(cx-60,cx+60,sy+30,0.6,[1,1.5]);
  txt('( '+(shop.prepared_by||'')+' )',cx,sy+36,S7,{color:GRAY,align:'center'});
  c.font=F(S7,true);const a=c.measureText('วันที่ ').width;c.font=F(S7);const b=c.measureText(docDate(f.date)).width;
  txt('วันที่ ',cx-(a+b)/2,sy+54,S7,{bold:true});txt(docDate(f.date),cx-(a+b)/2+a,sy+54,S7,{color:GRAY});
  return y;
}
// A one-page A4 PDF holding the page as a JPEG.
async function canvasPdf(cv){
  const jpg=new Uint8Array(await (await new Promise(r=>cv.toBlob(r,'image/jpeg',0.92))).arrayBuffer());
  const enc=new TextEncoder(),parts=[],offs=[];let len=0;
  const add=x=>{const b=typeof x==='string'?enc.encode(x):x;parts.push(b);len+=b.length};
  const obj=(n,body,stream)=>{offs[n]=len;add(n+' 0 obj\n'+body);if(stream){add('stream\n');add(stream);add('\nendstream')}add('\nendobj\n')};
  const draw='q 595 0 0 842 0 0 cm /Im0 Do Q';
  add('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1,'<< /Type /Catalog /Pages 2 0 R >>');
  obj(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
  obj(4,'<< /Type /XObject /Subtype /Image /Width '+cv.width+' /Height '+cv.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.length+' >>\n',jpg);
  obj(5,'<< /Length '+draw.length+' >>\n',enc.encode(draw));
  const xref=len;
  add('xref\n0 6\n0000000000 65535 f \n'+[1,2,3,4,5].map(n=>String(offs[n]).padStart(10,'0')+' 00000 n \n').join(''));
  add('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
  return new Blob(parts,{type:'application/pdf'});
}
// Fill in the details, preview, then share/save the PDF (or send it to the customer in the order's LINE chat).
async function openDocument(d,kind){
  const K=DOC_KINDS[kind];
  const layer=h('div',{class:'overlay viewer filelayer'});
  const body=h('div',{class:'ordersbody full'},h('div',{class:'empty'},'กำลังโหลดข้อมูลออเดอร์…'));
  layer.append(h('div',{class:'pickhead'},h('b',null,K.thai+' '+d.order_no),closeBtn(()=>layer.remove(),true)),body);
  document.body.append(layer);
  let res,data;
  try{[res,data]=await Promise.all([loadFonts().catch(()=>null),rpc('inbox_order_document',{p_order:d.id})]);
    await Promise.all([document.fonts.load('10px FCMinimal','ก'),document.fonts.load('10px FCMinimalBold','ก')]).catch(()=>{})}
  catch(e){body.replaceChildren(h('div',{class:'empty'},'โหลดข้อมูลออเดอร์ไม่สำเร็จ: '+e.message));return}
  const o=data.order;
  const f={kind,number:K.prefix+'-'+o.order_no,date:todayInput(),customer:o.customer||'',taxId:'',address:o.address||'',contact:o.customer_display||'',phone:o.phone||'',
    withholding:false,note:'',payment:'transfer',paymentDetail:'',due:''};
  const inp=(key,attrs)=>{const e=h(attrs&&attrs.rows?'textarea':'input',Object.assign({type:'text'},attrs||{}));e.value=f[key]||'';e.oninput=()=>{f[key]=e.value;redraw()};return e};
  const fld=(t,el)=>h('label',{class:'fld'},h('span',null,t),el);
  const wh=h('input',{type:'checkbox',onchange:()=>{f.withholding=wh.checked;redraw()}});
  const hasDue=h('input',{type:'checkbox'}),due=h('input',{type:'date',value:new Date(Date.now()+7*864e5).toLocaleDateString('en-CA',{timeZone:tz})});
  const syncDue=()=>{f.due=hasDue.checked?due.value:'';due.style.display=hasDue.checked?'':'none';redraw()};hasDue.onchange=syncDue;due.onchange=syncDue;due.style.display='none';
  const pay=h('select',{onchange:()=>{f.payment=pay.value;redraw()}},[['transfer','เงินโอน'],['cash','เงินสด'],['other','อื่นๆ']].map(([v,t])=>h('option',{value:v},t)));
  const cv=h('canvas',{class:'docpreview','aria-label':'ตัวอย่าง'+K.thai});
  let t=null;function redraw(){clearTimeout(t);t=setTimeout(()=>drawDocPage(cv,res,data,f,1.6),120)}
  const err=h('div',{class:'note err',style:'display:none'});
  const make=async()=>{const big=document.createElement('canvas');drawDocPage(big,res,data,f,3);return canvasPdf(big)};
  const name=()=>f.number.replace(/[\/\\:*?"<>|]/g,'-')+'.pdf';
  const share=h('button',{type:'button',class:'primary'},'แชร์ / บันทึก PDF');
  share.onclick=async()=>{err.style.display='none';share.disabled=true;
    try{fileSheet({file_name:name()},await make())}catch(e){err.textContent='สร้าง PDF ไม่สำเร็จ: '+e.message;err.style.display=''}finally{share.disabled=false}};
  const chat=d.conversation_id&&S.open===d.conversation_id&&/^line:/.test(S.open)?S.open:null;
  const send=chat?h('button',{type:'button',class:'sumbtn'},'ส่ง PDF ให้ลูกค้าในแชท'):null;
  if(send)send.onclick=async()=>{err.style.display='none';send.disabled=true;
    try{const pdf=await make();askSendFiles([new File([pdf],name(),{type:'application/pdf'})])}catch(e){err.textContent='สร้าง PDF ไม่สำเร็จ: '+e.message;err.style.display=''}finally{send.disabled=false}};
  body.replaceChildren(...[
    h('div',{class:'docwrap'},cv),
    h('div',{class:'ocard'},
      fld('เลขที่เอกสาร',inp('number')),
      fld('วันที่เอกสาร',(()=>{const e=h('input',{type:'date',value:f.date});e.onchange=()=>{if(e.value){f.date=e.value;redraw()}};return e})()),
      fld('ลูกค้า / ชื่อบริษัท',inp('customer')),
      fld('เลขประจำตัวผู้เสียภาษีของลูกค้า',inp('taxId',{placeholder:'ถ้ามี',inputmode:'numeric'})),
      fld('ที่อยู่ลูกค้า',inp('address',{rows:3})),
      fld('ชื่อผู้ติดต่อ',inp('contact')),fld('Phone',inp('phone',{inputmode:'tel'})),
      h('label',{class:'chk'},wh,' หัก ณ ที่จ่าย 3%'),
      kind==='invoice'?h('label',{class:'chk'},hasDue,' กำหนดวันชำระ'):null,kind==='invoice'?due:null,
      kind==='receipt'?fld('รับชำระโดย',pay):null,
      kind==='receipt'?fld('รายละเอียดการชำระ',inp('paymentDetail',{placeholder:'เช่น วันที่โอน'})):null,
      fld('หมายเหตุ',inp('note',{rows:2}))),
    err,share,send,
    h('div',{class:'meta'},'ข้อมูลร้าน (ที่อยู่ เลขผู้เสียภาษี บัญชีธนาคาร) มาจากตั้งค่าเอกสารของร้าน')].filter(Boolean));
  drawDocPage(cv,res,data,f,1.6);
}
function documentsBlock(d){
  const b=k=>h('button',{type:'button',class:'menuitem withicon',onclick:()=>openDocument(d,k)},icon('file'),DOC_KINDS[k].thai+' ('+DOC_KINDS[k].title+')');
  return h('div',{class:'ocard'},h('b',null,'เอกสาร'),b('quotation'),b('invoice'),b('receipt'));
}
// ---- new order that does not start from a chat: the Mac app's "ออเดอร์ใหม่" form (inbox_create_order, migration 059).
// The order is confirmed at once; prices, plan and checks are done again in SQL. The form is kept on this phone until saved.
const TH_SHORT=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
function shortDay(iso){if(!iso)return '';const [,m,d]=String(iso).slice(0,10).split('-').map(Number);return d+' '+TH_SHORT[(m||1)-1]}
function addDays(iso,n){const t=new Date(iso+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10)}
function guessChannel(url){const v=String(url).toLowerCase();
  if(/(^|[\/.])(line\.me|lin\.ee|line\.biz)([\/:?#]|$)/.test(v))return 'line';
  if(/(^|[\/.])tiktok\.com([\/:?#]|$)/.test(v))return 'tiktok';
  if(/(^|[\/.])(instagram\.com|ig\.me)([\/:?#]|$)/.test(v))return 'ig';return null}
const CHANNEL_TH={line:'LINE',tiktok:'TikTok',ig:'IG',facebook:'Facebook'};
async function openNewOrder(){
  const KEY='standbyy.neworder';
  const today=todayInput();
  const st={id:uuid(),customer:null,query:'',phone:'',channel:'line',link:'',address:'',created:today,needed:addDays(today,7),design:true,
    shipping:'pending',grabFee:'',rush:false,brief:'',lines:[],dType:'none',dVal:'',dReason:''};
  try{const sv=JSON.parse(localStorage.getItem(KEY)||'null');if(sv&&sv.id)Object.assign(st,sv);if(st.created>today)st.created=today}catch(e){}
  const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify(st))}catch(e){}};
  const layer=h('div',{class:'overlay viewer filelayer'});
  const body=h('div',{class:'ordersbody full'},h('div',{class:'empty'},'กำลังโหลดตารางสินค้า…'));
  layer.append(h('div',{class:'pickhead'},h('b',null,'ออเดอร์ใหม่'),closeBtn(()=>{layer.remove();if(st.lines.length||st.query||st.customer)toast('เก็บข้อมูลที่กรอกไว้ให้แล้ว')},true)),body);
  document.body.append(layer);
  let catalog,reasons=[];
  try{[catalog,reasons]=await Promise.all([rpc('inbox_catalog',{}),rpc('inbox_quick_texts',{}).then(q=>(q&&q.discount_reasons)||[]).catch(()=>[])])}
  catch(e){body.replaceChildren(h('div',{class:'empty'},'โหลดตารางสินค้าไม่สำเร็จ: '+e.message));return}
  let plan=null,planErr='',quote=null,busy=false;
  const fld=(t,el,hint)=>h('label',{class:'fld'},h('span',null,t),el,hint||null);
  const err=h('div',{class:'note err',style:'display:none'});
  const showErr=t=>{err.textContent=t;err.style.display=t?'':'none'};

  // customer
  const custBox=h('div');
  const hitsBox=h('div',{class:'hits'});
  const q=h('input',{type:'text',placeholder:'พิมพ์เพื่อค้นหา หรือชื่อลูกค้าใหม่',value:st.query,autocomplete:'off'});
  let searchT=null,searchN=0;
  q.oninput=()=>{st.query=q.value;persist();clearTimeout(searchT);const n=++searchN;
    if(q.value.trim().length<2){hitsBox.replaceChildren();return}
    searchT=setTimeout(async()=>{try{const hits=await rpc('inbox_search_customers',{p_query:q.value.trim()});if(n!==searchN||st.customer)return;drawHits(hits||[])}catch(e){}},250)};
  const drawHits=hits=>hitsBox.replaceChildren(...(hits.length?[h('div',{class:'meta warn'},'พบลูกค้าเดิม เลือกคนเดิมเพื่อรวมประวัติ'),
    ...hits.map(x=>h('button',{type:'button',class:'menuitem',onclick:()=>pick(x)},h('b',null,x.display_name),' ',h('small',null,(CHANNEL_TH[x.channel]||x.channel)+' '+(x.phone||''))))]:[]));
  const chSel=h('select',null,[['line','LINE'],['tiktok','TikTok'],['ig','IG']].map(([v,t])=>h('option',{value:v},t)));chSel.value=st.channel;
  chSel.onchange=()=>{st.channel=chSel.value;persist()};
  const linkWarn=h('div',{class:'meta warn',style:'display:none'});
  const link=h('input',{type:'url',placeholder:'วางลิงก์แชท แอปเดาช่องทางให้',value:st.link});
  const checkLink=()=>{const v=st.link.toLowerCase();const bad=v.includes('chat.line.biz')&&!/^https:\/\/chat\.line\.biz\/[^/]+\/chat\/U[0-9a-f]{6,}/i.test(st.link);
    linkWarn.textContent=bad?'ลิงก์นี้ไม่ใช่ห้องแชทของลูกค้า เปิดห้องแชทก่อนแล้วก็อปลิงก์ใหม่':'';linkWarn.style.display=bad?'':'none'};
  link.oninput=()=>{st.link=link.value;const c=guessChannel(link.value);if(c){st.channel=c;chSel.value=c}checkLink();persist()};
  const phone=h('input',{type:'tel',inputmode:'tel',placeholder:'08x-xxx-xxxx',value:st.phone,oninput:e=>{st.phone=e.target.value;persist()}});
  const phoneFld=fld('เบอร์โทร',phone);
  const address=h('textarea',{rows:2,placeholder:'บ้านเลขที่ ถนน แขวง เขต จังหวัด รหัสไปรษณีย์',oninput:e=>{st.address=e.target.value;persist()}});address.value=st.address;
  function pick(x){st.customer=x;hitsBox.replaceChildren();st.channel=x.channel in CHANNEL_TH?x.channel:st.channel;chSel.value=st.channel;
    if(!st.address&&x.default_address){st.address=x.default_address;address.value=st.address}
    if(!st.link&&x.channel_link){st.link=x.channel_link;link.value=st.link}
    persist();drawCustomer();check()}
  function drawCustomer(){
    if(st.customer){const c=st.customer;custBox.replaceChildren(h('div',{class:'pickedcust'},h('div',null,h('b',null,c.display_name),h('small',null,' '+(CHANNEL_TH[c.channel]||c.channel)+' '+(c.phone||''))),
      h('button',{type:'button',class:'linkbtn',onclick:()=>{st.customer=null;persist();drawCustomer();check()}},'เปลี่ยน')));phoneFld.style.display='none'}
    else{custBox.replaceChildren(q,hitsBox);phoneFld.style.display=''}
  }

  // dates and shipping
  const created=h('input',{type:'date',max:today,value:st.created});
  const backNote=h('div',{class:'meta warn',style:'display:none'},'บันทึกย้อนหลัง วางแผนวันจากวันที่รับออเดอร์ และไม่บล็อกเรื่องไม่ทัน');
  const needed=h('input',{type:'date',value:st.needed});
  created.onchange=()=>{if(!created.value)return;st.created=created.value>today?today:created.value;created.value=st.created;
    if(st.needed<st.created){st.needed=addDays(st.created,7);needed.value=st.needed}backNote.style.display=st.created<today?'':'none';persist();loadPlan()};
  needed.onchange=()=>{if(!needed.value)return;st.needed=needed.value;persist();loadPlan()};
  const design=h('select',null,h('option',{value:'1'},'ร้านออกแบบ'),h('option',{value:'0'},'มีแบบแล้ว'));design.value=st.design?'1':'0';
  design.onchange=()=>{st.design=design.value==='1';persist();loadPlan()};
  const ship=h('select',null,h('option',{value:'pending'},'รอคอนเฟิร์มวิธีจัดส่ง'),...(catalog.shipping||[]).map(s=>h('option',{value:s.method},s.fee!=null?s.label+' · '+money2(s.fee)+' บาท':s.label)));ship.value=st.shipping;
  const grab=h('input',{type:'number',inputmode:'decimal',placeholder:'ค่า Grab ตามระยะทาง (บาท)',value:st.grabFee,oninput:e=>{st.grabFee=e.target.value;persist();drawSummary()}});
  ship.onchange=()=>{st.shipping=ship.value;persist();grab.style.display=feeFixed()?'none':'';loadPlan();drawSummary()};
  const planBox=h('div');
  const shipRule=()=>(catalog.shipping||[]).find(s=>s.method===st.shipping);
  const feeFixed=()=>st.shipping==='pending'||(shipRule()&&shipRule().fee!=null);
  const fee=()=>st.shipping==='pending'?0:(shipRule()&&shipRule().fee!=null?Number(shipRule().fee):Number(st.grabFee)||0);
  const units=()=>st.lines.reduce((n,l)=>n+l.quantity,0);
  let planT=null,planN=0;
  function loadPlan(){clearTimeout(planT);const n=++planN;
    if(st.needed<st.created){plan=null;planErr='';drawPlan();return}
    planT=setTimeout(async()=>{try{const p=await rpc('inbox_plan_new_order',{p_needed:st.needed,p_shipping:st.shipping,p_needs_design:st.design,p_created:st.created,p_units:units()});
      if(n!==planN)return;plan=p;planErr=''}catch(e){if(n!==planN)return;planErr=e.message}drawPlan();drawSummary();check()},200)}
  function drawPlan(){
    if(!plan){planBox.replaceChildren(planErr?h('div',{class:'note err'},planErr):'');return}
    const s=plan.status,title=s==='ok'?'ทันแน่นอน':s==='tight'?'พอดีเป๊ะ':'ทำไม่ทัน';
    const hint=s==='ok'?'เหลือ buffer '+plan.buffer_days+' วันทำการ':s==='tight'?'ไม่มี buffer แนะนำตั้งเป็นงานเร่ง':'เลยวันปิดแบบแล้ว ต้องยืนยันรับงานเร่ง';
    const rush=h('input',{type:'checkbox'});rush.checked=st.rush||s!=='ok';rush.disabled=s!=='ok';rush.onchange=()=>{st.rush=rush.checked;persist()};
    const nodes=[h('div',null,h('b',null,title),' '+hint+(plan.after_cutoff_today?' · เลยรอบส่งวันนี้แล้ว':'')),
      h('div',{class:'meta'},'ปิดแบบ '+shortDay(plan.design_deadline)+' → ส่งออก '+shortDay(plan.ship_by)+' → ใช้งาน '+shortDay(st.needed)),
      h('label',{class:'chk'},rush,' งานเร่ง')];
    const cap=plan.capacity||[];
    if(units()>0&&cap.length){const over=cap.filter(d=>d.capacity>0&&d.units>d.capacity);
      nodes.push(over.length?h('div',{class:'meta',style:'color:var(--danger,#b3261e)'},'คิวผลิตเต็ม '+over.length+' วัน รับได้แต่ต้องเผื่อเวลา: '+over.map(d=>shortDay(d.date)+' '+d.units+'/'+d.capacity).join(' · '))
        :h('div',{class:'meta'},'คิวผลิตช่วงนี้ว่างพอ สูงสุด '+Math.max(...cap.map(d=>d.units))+'/'+cap[0].capacity+' ชิ้นต่อวัน (รวมงานนี้แล้ว)'))}
    planBox.replaceChildren(h('div',{class:'planbox '+s},...nodes));
  }

  // items
  const types=catalog.types||[];
  const typeSel=h('select',null,h('option',{value:''},'เลือกประเภทสินค้า'),...types.map(t=>h('option',{value:t.id},t.name)));
  const sizeSel=h('select',{disabled:true},h('option',{value:''},'เลือกขนาด'));
  const rulesNote=h('div',{class:'meta'});
  const custom=h('input',{type:'checkbox'});
  const cSize=h('input',{type:'text',placeholder:'ขนาดพิเศษ (เช่น 80×200 ซม.)'}),cPrice=h('input',{type:'number',inputmode:'decimal',placeholder:'ราคาต่อชิ้น (บาท)'});
  const customBox=h('div',{style:'display:none;gap:8px;flex-direction:column'},cSize,cPrice);
  const qty=h('input',{type:'number',inputmode:'numeric',min:'1',max:'999',value:'1'});
  const spec=h('input',{type:'text',maxlength:'200',placeholder:'สเปคเพิ่มเติม เช่น ขาตั้ง 2 ขา, เคลือบด้าน'});
  const typeOf=()=>types.find(t=>t.id===typeSel.value);
  typeSel.onchange=()=>{const t=typeOf();
    sizeSel.replaceChildren(h('option',{value:''},t?'เลือกขนาด':'เลือกประเภทสินค้าก่อน'),...(t?t.sizes:[]).map(z=>h('option',{value:z.id},z.label+' · '+money2(z.price)+' บาท')));
    sizeSel.disabled=!t;
    const rt=t&&t.rules.length?t.rules.map(r=>r.type==='unit_price_tier'&&r.unit_price!=null?r.min_qty+' ชิ้นขึ้นไป '+money2(r.unit_price)+' บาท/ชิ้น':r.percent!=null?r.min_qty+' ชิ้นขึ้นไป ลด '+money2(r.percent)+'%':'').filter(Boolean).join(' • ')+' (นับรวมทุกขนาดของสินค้านี้)':'';
    rulesNote.textContent=rt;
    if(t&&t.spec&&!spec.value)spec.placeholder=t.spec};
  // suggested custom price: height × width (cm) × the product's rate
  cSize.oninput=()=>{const t=typeOf(),rate=(t&&t.custom_size_rate)||catalog.custom_size_rate;const m=cSize.value.match(/(\d+(?:\.\d+)?)\s*[x×*]\s*(\d+(?:\.\d+)?)/i);
    cPrice.placeholder=rate&&m?'ราคาแนะนำ '+money2(Math.round(m[1]*m[2]*rate))+' บาท':'ราคาต่อชิ้น (บาท)'};
  custom.onchange=()=>{customBox.style.display=custom.checked?'flex':'none';sizeSel.style.display=custom.checked?'none':'';spec.style.display=custom.checked?'none':''};
  const addBtn=h('button',{type:'button',class:'sumbtn'},'เพิ่มรายการ');
  addBtn.onclick=()=>{showErr('');const n=Number(qty.value),t=typeOf();
    if(!Number.isInteger(n)||n<1||n>999)return showErr('จำนวนต้องเป็นเลข 1-999');
    if(st.lines.length>=50)return showErr('ใส่ได้ไม่เกิน 50 รายการ');
    if(!t)return showErr('เลือกประเภทสินค้าก่อน');
    if(custom.checked){let price=Number(cPrice.value);
      if(cPrice.value===''&&/ราคาแนะนำ/.test(cPrice.placeholder))price=Number(cPrice.placeholder.replace(/[^\d.]/g,''));
      if(!cSize.value.trim()||!(price>0))return showErr('กรอกขนาดและราคาต่อชิ้นของขนาดพิเศษให้ครบ');
      st.lines.push({key:uuid(),custom:true,product:t.name,size:cSize.value.trim(),quantity:n,price});cSize.value=cPrice.value='';cSize.oninput()}
    else{const z=t.sizes.find(x=>x.id===sizeSel.value);if(!z)return showErr('เลือกขนาดก่อน');
      st.lines.push({key:uuid(),size_id:z.id,product:t.name,size:z.label,quantity:n,price:Number(z.price),spec:spec.value.trim()});sizeSel.value='';spec.value=''}
    qty.value='1';persist();linesChanged()};
  const list=h('div',{class:'items'});
  const lineTotal=l=>{if(l.custom)return l.price*l.quantity;const ql=quote&&(quote.lines||[]).find(x=>x.key===l.key);return ql?Number(ql.total):l.price*l.quantity};
  const lineRule=l=>{const ql=!l.custom&&quote&&(quote.lines||[]).find(x=>x.key===l.key);return ql&&ql.rule||''};
  function drawLines(){
    list.replaceChildren(...(st.lines.length?st.lines.map((l,i)=>{
      const qi=h('input',{type:'number',class:'qtyin',inputmode:'numeric',min:'1',max:'999',value:String(l.quantity),'aria-label':'จำนวน'});
      qi.onchange=()=>{const v=Math.round(Number(qi.value));if(v>=1&&v<=999){l.quantity=v;persist();linesChanged()}else qi.value=String(l.quantity)};
      const sp=l.custom?null:h('input',{type:'text',maxlength:'200',placeholder:'สเปคเพิ่มเติม',value:l.spec||'',oninput:e=>{l.spec=e.target.value;persist()}});
      const rm=closeBtn(()=>{st.lines.splice(i,1);persist();linesChanged()});rm.setAttribute('aria-label','ลบรายการนี้');
      const rule=lineRule(l);
      return h('div',{class:'nline'},h('div',{class:'irow'},h('span',null,l.product+' · '+l.size+(l.custom?' (ขนาดพิเศษ)':'')),h('b',null,baht(lineTotal(l)))),
        h('div',{class:'irow'},h('span',null,'จำนวน ',qi),rm),rule?h('div',{class:'meta',style:'color:var(--ok,#2e7d32)'},rule):null,sp)}):
      [h('div',{class:'meta'},'ยังไม่มีรายการ เลือกสินค้าด้านบนแล้วกด เพิ่มรายการ')]));
  }
  let quoteN=0;
  async function loadQuote(){const n=++quoteN;const rows=st.lines.filter(l=>!l.custom).map(l=>({key:l.key,size_id:l.size_id,quantity:l.quantity}));
    if(!rows.length){quote=null;drawLines();drawSummary();return}
    try{const r=await rpc('inbox_quote_items',{p_items:rows});if(n!==quoteN)return;quote=r}catch(e){if(n!==quoteN)return;quote=null}
    drawLines();drawSummary()}
  function linesChanged(){drawLines();drawSummary();loadQuote();loadPlan();check()}

  // discount and summary
  const dType=h('select',null,[['none','ไม่มีส่วนลด'],['percent','ส่วนลด %'],['amount','ส่วนลดเป็นเงิน (บาท)']].map(([v,t])=>h('option',{value:v},t)));dType.value=st.dType;
  const dVal=h('input',{type:'number',inputmode:'decimal',placeholder:'ค่าส่วนลด',value:st.dVal});
  const dReason=h('input',{type:'text',maxlength:'200',placeholder:'เหตุผลส่วนลด',list:'ndreasons',value:st.dReason});
  const dl=h('datalist',{id:'ndreasons'},reasons.map(r=>h('option',{value:r})));
  const syncD=()=>{st.dType=dType.value;st.dVal=dVal.value;st.dReason=dReason.value;dVal.style.display=dReason.style.display=st.dType==='none'?'none':'';persist();drawSummary();check()};
  dType.onchange=syncD;dVal.oninput=syncD;dReason.oninput=syncD;
  const itemsTotal=()=>st.lines.reduce((n,l)=>n+lineTotal(l),0);
  const dNum=()=>Number(st.dVal)||0;
  const discount=()=>{const t=itemsTotal(),v=dNum();return st.dType==='percent'?Math.round(t*Math.min(Math.max(v,0),100))/100:st.dType==='amount'?Math.min(Math.max(v,0),t):0};
  const total=()=>itemsTotal()-discount()+fee();
  const sumBox=h('div');
  function drawSummary(){
    const d=discount(),t=itemsTotal();
    const over=d>0&&t>0&&plan&&d/t*100>plan.max_discount_percent_admin+1e-9;
    const shipT=st.shipping==='pending'?'รอคอนเฟิร์ม':((shipRule()||{}).label||st.shipping);
    sumBox.replaceChildren(...[
      h('div',{class:'kv'},h('span',null,'ยอดรวมสินค้า'),h('span',null,baht(t))),
      d>0?h('div',{class:'kv'},h('span',null,'ส่วนลด'),h('span',null,'−'+baht(d))):null,
      over?h('div',{class:'meta',style:'color:var(--danger,#b3261e)'},'เกินเพดาน '+money2(plan.max_discount_percent_admin)+'% ต้องให้เจ้าของร้านอนุมัติ'):null,
      h('div',{class:'kv'},h('span',null,'ค่าส่ง ('+shipT+')'),h('span',null,baht(fee()))),
      h('div',{class:'kv total'},h('b',null,'รวมสุทธิ'),h('b',null,baht(total())))].filter(Boolean));
  }
  const copyBtn=h('button',{type:'button',class:'linkbtn'},'ก็อปสรุปราคาเป็นข้อความ');
  copyBtn.onclick=async()=>{if(!st.lines.length)return;
    const blocks=st.lines.map(l=>{const t=lineTotal(l),unit=l.quantity>0?Math.round(t/l.quantity*100)/100:t;
      let size=l.size.trim().replace(/\s*(cm|ซม\.?)\s*$/i,'');if(/\d/.test(size))size+=' ซม.';
      return '🌟 '+l.product+' ขนาด '+size+' ('+money2(unit)+' บาท) x '+l.quantity+' ชิ้น\nราคา '+money2(t)+' บาท'}).join('\n\n');
    const shipT=st.shipping==='pending'?'รอคอนเฟิร์ม':((shipRule()||{}).label||st.shipping);
    const tail=['วิธีจัดส่ง : '+shipT+(fee()>0?' '+money2(fee())+' บาท':''),'วันที่ต้องการใช้งาน : '+shortDay(st.needed)];
    if(discount()>0)tail.push('ส่วนลด : '+money2(discount())+' บาท');
    tail.push('รวมราคาทั้งหมด '+money2(total())+' บาท');
    try{await navigator.clipboard.writeText(blocks+'\n\n'+tail.join('\n'));toast('ก็อปสรุปราคาแล้ว วางในแชทได้เลย')}catch(e){toast('ก็อปไม่ได้: '+e.message)}};

  // save
  const name=()=>st.customer?st.customer.display_name:st.query.trim();
  const blocker=()=>{
    if(!name())return 'กรอกชื่อลูกค้า';
    if(!st.lines.length)return 'ยังไม่มีรายการสินค้า';
    if(st.dType!=='none'&&st.dVal!==''&&isNaN(Number(st.dVal)))return 'ใส่ตัวเลขส่วนลด';
    if(st.dType==='percent'&&dNum()>100)return 'ส่วนลดไม่เกิน 100%';
    if(discount()>0&&!st.dReason.trim())return 'ใส่เหตุผลส่วนลด';
    if(st.needed<st.created)return 'วันใช้งานต้องไม่ก่อนวันที่รับออเดอร์';
    if(!feeFixed()&&!(Number(st.grabFee)>=0&&st.grabFee!==''))return 'กรอกค่า Grab';
    return null};
  const blockEl=h('div',{class:'meta'});
  const save=h('button',{type:'button',class:'primary'},'บันทึกออเดอร์');
  function check(){const b=blocker();blockEl.textContent=b||'';save.disabled=!!b||busy}
  save.onclick=async()=>{
    if(blocker()||busy)return;showErr('');
    const backdated=st.created<today;
    let accept=backdated;
    if(plan&&plan.status==='impossible'&&!backdated){if(!await confirm('เลยวันปิดแบบแล้ว ยืนยันรับเป็นงานเร่ง?'))return;accept=true}
    else if(!await confirm('บันทึกออเดอร์ของ '+name()+' ('+st.lines.length+' รายการ รวม '+baht(total())+')?'))return;
    busy=true;check();save.textContent='กำลังบันทึก…';
    const sentType=dNum()>0?st.dType:'none';
    try{
      const r=await rpc('inbox_create_order',{p_id:st.id,p_customer:st.customer?st.customer.id:null,
        p_new_customer:st.customer?null:{display_name:name(),phone:st.phone.trim()},p_source_channel:st.channel,p_source_link:st.link.trim(),
        p_address:st.address.trim(),p_items:st.lines.map(l=>l.custom?{product_name:l.product,size_label:l.size,quantity:l.quantity,unit_price:l.price}:{size_id:l.size_id,quantity:l.quantity,spec_note:l.spec||''}),
        p_shipping:st.shipping,p_shipping_fee:feeFixed()?null:fee(),p_needs_design:st.design,p_needed:st.needed,
        p_discount_type:sentType,p_discount_value:sentType==='none'?0:dNum(),p_discount_reason:discount()>0?st.dReason.trim():null,
        p_rush:st.rush,p_brief:st.brief.trim(),p_accept_impossible:accept,p_created:st.created});
      try{localStorage.removeItem(KEY)}catch(e){}
      layer.remove();toast('สร้างออเดอร์ '+r.order_no+' แล้ว');
      if(S.ord){loadOrders(true);openOrderDetail(r.id)}
    }catch(e){showErr(e.message)}
    finally{busy=false;save.textContent='บันทึกออเดอร์';check()}
  };
  const brief=h('textarea',{rows:3,maxlength:'4000',placeholder:'รายละเอียดการออกแบบ / คอมเมนต์จากลูกค้า',oninput:e=>{st.brief=e.target.value;persist()}});brief.value=st.brief;
  layer.addEventListener('input',()=>check());
  body.replaceChildren(
    h('div',{class:'ocard'},h('b',null,'ลูกค้า'),h('div',{class:'meta'},'ค้นหาก่อน ถ้าไม่เจอค่อยสร้างใหม่'),fld('ชื่อ / เบอร์ / handle',custBox),
      fld('ช่องทาง',chSel),fld('ลิงก์แชท',link,linkWarn),phoneFld,fld('ที่อยู่จัดส่ง',address)),
    h('div',{class:'ocard'},h('b',null,'กำหนดส่ง'),h('div',{class:'meta'},'กรอกวันใช้งาน แล้วระบบถอยวันให้'),
      fld('วันที่รับออเดอร์',created,backNote),fld('วันที่ลูกค้าต้องการใช้งาน',needed),fld('artwork',design),fld('วิธีส่ง',ship),grab,planBox),
    h('div',{class:'ocard'},h('b',null,'รายละเอียดงาน'),brief),
    h('div',{class:'ocard'},h('b',null,'เพิ่มสินค้า'),fld('ประเภท',typeSel),rulesNote,fld('ขนาด',sizeSel),customBox,
      h('label',{class:'chk'},custom,' ขนาดพิเศษ (กำหนดราคาเอง)'),fld('จำนวน',qty),spec,addBtn),
    h('div',{class:'ocard'},h('b',null,'สรุปราคา'),list,h('div',{class:'fld'},h('span',null,'ส่วนลด'),dType,dVal,dReason,dl),sumBox,copyBtn),
    h('div',{class:'meta'},'ปิดหน้านี้ได้ ข้อมูลที่กรอกจะถูกเก็บไว้จนกว่าจะบันทึกออเดอร์'),
    err,blockEl,save);
  grab.style.display=feeFixed()?'none':'';backNote.style.display=st.created<today?'':'none';
  dVal.style.display=dReason.style.display=st.dType==='none'?'none':'';
  drawCustomer();checkLink();linesChanged();
}
// ---- AI สร้างออเดอร์ (POST /v1/ai/order): the AI reads the chat and proposes an order from the shop's sizes; nothing is
// saved until the admin confirms (as an order draft) or opens it in the usual draft form to change it first.
const SHIP_TH={pending:'รอคอนเฟิร์ม',ems:'EMS',grab_normal:'Grab (ร้านเรียก)',grab_from_customer:'Grab (ลูกค้าเรียก)',pickup:'รับที่ร้าน'};
function chooseChatOrder(){
  const close=()=>overlay.remove();
  const opt=(ic,t,sub,fn)=>h('button',{type:'button',class:'moreitem',onclick:()=>{close();fn()}},icon(ic),h('span',{class:'mi'},h('b',null,t),h('small',null,sub)),h('span',{class:'chev'},'›'));
  const overlay=h('div',{class:'overlay',style:'z-index:40',onclick:e=>{if(e.target===overlay)close()}},h('div',{class:'sheet'},h('h2',null,'สร้างออเดอร์'),
    opt('sparkle','AI สร้างออเดอร์','ให้ AI อ่านแชทแล้วสรุปรายการ วันใช้งาน การจัดส่ง',openAIOrder),
    opt('tag','กรอกเอง','เลือกสินค้า ขนาด และวันใช้งานเอง',openDraftOrder),
    h('div',{class:'actions'},h('button',{type:'button',onclick:close},'ยกเลิก'))));
  document.body.append(overlay);
}
async function openAIOrder(){
  const chat=S.open,c=conv(chat);if(!c)return;
  const requestID=uuid();
  const layer=h('div',{class:'overlay viewer filelayer'});
  const body=h('div',{class:'ordersbody full'});
  layer.append(h('div',{class:'pickhead'},h('b',null,'AI สร้างออเดอร์ · '+(c.customer||'ลูกค้า')),closeBtn(()=>layer.remove(),true)),body);
  document.body.append(layer);
  let catalog;
  async function load(){
    body.replaceChildren(h('div',{class:'empty'},h('div',{class:'spin'}),'AI กำลังอ่านแชทและสรุปออเดอร์…'));
    let p;
    try{
      catalog=catalog||await rpc('inbox_draft_catalog',{});
      p=await apiAI('/v1/ai/order',{id:chat,catalog:catalog.map(z=>({id:String(z.id).toLowerCase(),product:z.product,size:z.size,price:Number(z.price)}))},AI_MS.order);
    }catch(e){body.replaceChildren(h('div',{class:'note err'},e.message),h('button',{type:'button',class:'primary',onclick:load},'ลองอีกครั้ง'));return}
    show(p);
  }
  function show(p){
    const byId=id=>catalog.find(z=>String(z.id).toLowerCase()===String(id||'').toLowerCase());
    const lines=(p.items||[]).filter(i=>i.size_id&&byId(i.size_id)).map(i=>{const z=byId(i.size_id);return {z,quantity:i.quantity}});
    const customs=(p.items||[]).filter(i=>!i.size_id||!byId(i.size_id));
    const note=(()=>{const cs=customs.map(i=>i.product+' '+i.size+' × '+i.quantity);const n=p.note||'';
      return cs.length?(n?n+'\n':'')+'ขนาดพิเศษที่ลูกค้าขอ (ใส่ราคาก่อน): '+cs.join(', '):n})();
    const needed=p.neededDate&&/^\d{4}-\d{2}-\d{2}$/.test(p.neededDate)?p.neededDate:null;
    const blockers=[];
    if(!lines.length)blockers.push('ยังไม่มีสินค้าจากตารางสินค้า');
    if(!needed)blockers.push('ยังไม่รู้วันที่ลูกค้าต้องใช้งาน');
    if(customs.length)blockers.push('มีขนาดพิเศษที่ต้องใส่ราคาเอง');
    const err=h('div',{class:'note err',style:'display:none'});
    const go=h('button',{type:'button',class:'primary',disabled:!!blockers.length},'คอนเฟิร์ม สร้างออเดอร์');
    const edit=h('button',{type:'button',class:'sumbtn'},'แก้ไขก่อนสร้าง');
    edit.onclick=()=>{
      // fill the usual draft form (kept per chat on this phone) and open it
      try{localStorage.setItem('standbyy.draft.'+chat,JSON.stringify({lines:lines.map(l=>({label:l.z.product+' '+l.z.size,price:Number(l.z.price),quantity:l.quantity,payload:{size_id:l.z.id,quantity:l.quantity}})),
        needed:needed||'',ship:SHIP_TH[p.shipping]?p.shipping:'pending',note:note.slice(0,2000),dType:'none',dVal:'',dReason:''}))}catch(e){}
      layer.remove();openDraftOrder()};
    go.onclick=async()=>{
      if(blockers.length)return;err.style.display='none';go.disabled=edit.disabled=true;go.textContent='กำลังสร้าง…';
      try{
        if(!await ensureShiftAndChat(chat,'ต้องเข้าเวรและเป็นผู้ดูแลแชทนี้ก่อนจึงสร้างออเดอร์ได้'))return;
        const d=await rpc('inbox_create_order_draft',{p_id:requestID,p_conversation:chat,p_needed:needed,p_shipping:SHIP_TH[p.shipping]?p.shipping:'pending',
          p_items:lines.map(l=>({size_id:l.z.id,quantity:l.quantity})),p_note:note.slice(0,2000)});
        layer.remove();toast('สร้างออเดอร์ร่าง '+d.order_no+' แล้ว');openChatOrders();
      }catch(e){err.textContent=e.message;err.style.display=''}
      finally{go.disabled=!!blockers.length;edit.disabled=false;go.textContent='คอนเฟิร์ม สร้างออเดอร์'}
    };
    const itemRows=[...lines.map(l=>h('div',{class:'item'},h('span',null,l.z.product+' · '+l.z.size+' × '+l.quantity),h('b',null,baht(Number(l.z.price)*l.quantity)))),
      ...customs.map(i=>h('div',{class:'item'},h('span',null,i.product+' · '+i.size+' (ขนาดพิเศษ) × '+i.quantity),h('span',{class:'warntext'},'ใส่ราคาเอง')))];
    body.replaceChildren(...[
      p.summary?h('div',{class:'ocard'},h('div',null,p.summary)):null,
      h('div',{class:'ocard'},h('b',null,'รายการสินค้า'),...(itemRows.length?itemRows:[h('div',{class:'meta'},'AI ไม่พบสินค้าที่ลูกค้าสั่ง')]),
        lines.length?h('div',{class:'meta'},'ราคาก่อนส่วนลด ระบบคำนวณส่วนลดตามจำนวนเมื่อบันทึก'):null),
      h('div',{class:'ocard'},h('b',null,'วันใช้งานและการจัดส่ง'),
        h('div',{class:'kv'},h('span',null,'วันที่ลูกค้าต้องใช้งาน'),h('b',{class:needed?'':'warntext'},needed?docDate(needed):'ยังไม่ระบุ')),
        h('div',{class:'kv'},h('span',null,'รับสินค้า'),h('b',null,SHIP_TH[p.shipping]||'รอคอนเฟิร์ม'))),
      p.note?h('div',{class:'ocard'},h('b',null,'โน้ตออเดอร์'),h('div',{style:'white-space:pre-wrap'},p.note)):null,
      (p.missing||[]).length?h('div',{class:'ocard'},h('b',null,'ควรถามลูกค้าเพิ่ม'),h('ul',{class:'bullets'},p.missing.map(m=>h('li',null,m)))):null,
      h('div',{class:'meta'},'AI อาจสรุปผิดได้ ตรวจรายการก่อนคอนเฟิร์ม ออเดอร์จะถูกสร้างเป็นออเดอร์ร่าง'),
      blockers.length?h('div',{class:'meta warntext'},blockers.join(' • ')+' กด แก้ไขก่อนสร้าง'):null,
      err,go,edit].filter(Boolean));
  }
  load();
}

// ---- สถานะออเดอร์ (GET /v1/orders/watch): what the AI found the shop still owes each customer, plus orders due or late.
const WATCH_STAGES=[
  {k:'not_created',short:'ยังไม่สร้างออเดอร์',title:'สั่งแล้วแต่ยังไม่สร้างออเดอร์',todo:'สร้างออเดอร์จากแชท',color:'#c46a00',
    when:['ลูกค้าคอนเฟิร์มสั่ง ส่งสลิป หรือบอกว่าโอนแล้ว','หรือแอดมินส่ง artwork หรือรับปากวันออกแบบ ผลิต หรือส่งของ','หรือ AI เจองานกลุ่มอื่น (รอส่งแบบ โอนแล้ว ส่งแล้ว) ในแชทที่ยังไม่มีออเดอร์','และแชทนี้ยังไม่มีออเดอร์ที่ยังไม่ปิดผูกอยู่ (แสดงแชทละรายการ)'],
    not:['ลูกค้าแค่ถามราคาหรือยังตัดสินใจไม่ได้','แชทมีออเดอร์ผูกอยู่แล้ว แม้สถานะยังเป็น "ยังไม่สั่งงาน"'],leaves:'สร้างออเดอร์หรือผูกออเดอร์กับแชทนี้'},
  {k:'waiting_design',short:'รอแก้แบบ',title:'รอแก้แบบ (แบบยังไม่อนุมัติ)',todo:'ส่งหรือแก้แบบให้ลูกค้า',color:'#7b3fb5',
    when:['ลูกค้าแจ้งความต้องการหรือส่งรูปให้ออกแบบแล้ว','แอดมินรับปากว่าจะส่งหรืออัปเดตแบบ หรือลูกค้าขอแก้แบบ','แต่หลังจากนั้นร้านยังไม่ได้ส่งรูปแบบในแชท','และออเดอร์ยังไม่ถึงขั้นอนุมัติแบบ'],
    not:['ร้านส่งรูปหลังคำขอแล้ว (ถือว่าส่งแบบแล้ว)','แชทที่ยังไม่มีออเดอร์ (อยู่ในกลุ่มยังไม่สร้างออเดอร์)'],leaves:'อัปโหลดแบบใหม่ในออเดอร์ หรือเลื่อนสถานะเลยขั้นออกแบบ'},
  {k:'waiting_confirm',short:'รอลูกค้าคอนเฟิร์มแบบ',title:'รอลูกค้าคอนเฟิร์มแบบ',todo:'ทวงถามลูกค้าให้คอนเฟิร์มแบบ',color:'#1f6fd1',
    when:['ร้านส่งแบบให้ลูกค้าดูแล้ว','แต่ลูกค้ายังไม่ได้คอนเฟิร์มแบบในแชท'],not:['แชทที่ยังไม่มีออเดอร์ (อยู่ในกลุ่มยังไม่สร้างออเดอร์)'],leaves:'เลื่อนสถานะออเดอร์เลยขั้นออกแบบ (อนุมัติแบบแล้ว)'},
  {k:'to_ship',short:'รอส่งของ',title:'รอส่งของ (แบบอนุมัติแล้ว)',todo:'ผลิตและส่งของ',color:'#3f51b5',
    when:['ออเดอร์ที่อนุมัติแบบแล้ว กำลังผลิต หรือพร้อมส่ง','และยังไม่ได้ส่ง','ดูจากข้อมูลออเดอร์โดยตรง ไม่ได้ใช้ AI'],
    not:['AI เจอในแชทว่าส่งแล้ว (อยู่ในกลุ่มส่งแล้ว ยังไม่ปิดงาน)','ออเดอร์ที่เลยกำหนดส่งเกิน 14 วัน (แสดงเป็นจำนวนท้ายรายการ)'],leaves:'เปลี่ยนสถานะเป็นส่งแล้ว'},
  {k:'slip_unrecorded',short:'โอนแล้ว ยังไม่บันทึก',title:'โอนแล้วแต่ยังไม่บันทึกชำระ',todo:'บันทึกชำระในออเดอร์',color:'#2e7d32',
    when:['ร้านตอบรับยอด เช่น "ได้รับยอดแล้ว" "ยอดเข้าแล้ว"','หรือลูกค้าบอกว่าโอนแล้ว ส่งสลิปแล้ว','หรือลูกค้าส่งรูปหลังร้านส่งยอด แล้วร้านตอบต่อเหมือนได้รับเงิน','และออเดอร์ยังไม่ได้บันทึกว่าชำระครบ'],
    not:['ลูกค้าบอกว่าจะโอน หรือขอโอนทีหลัง','ร้านแค่ส่งยอดหรือขอให้โอน','แชทที่ยังไม่มีออเดอร์ (อยู่ในกลุ่มยังไม่สร้างออเดอร์)'],leaves:'บันทึกชำระครบในออเดอร์'},
  {k:'shipped_unclosed',short:'ส่งแล้ว ยังไม่ปิดงาน',title:'ส่งแล้วแต่ยังไม่ปิดงาน',todo:'เปลี่ยนสถานะเป็นส่งแล้ว',color:'#00897b',
    when:['ร้านบอกว่าเรียกรถแล้ว ส่งงานแล้ว หรือส่งเรียบร้อย','มีลิงก์ติดตาม Lalamove หรือ Grab บิล หรือเลขพัสดุ','หรือลูกค้าบอกว่ามารับแล้วหรือได้รับของแล้ว','แต่ออเดอร์ยังไม่เป็น "ส่งแล้ว" หรือ "เสร็จ"'],
    not:['ร้านรับปากว่าจะส่งวันไหน แต่ยังไม่ได้ส่ง','งานพร้อมแล้วรอเรียกรถ หรือนัดรับ','แชทที่ยังไม่มีออเดอร์ (อยู่ในกลุ่มยังไม่สร้างออเดอร์)'],leaves:'เปลี่ยนสถานะออเดอร์เป็นส่งแล้ว'},
  {k:'late',short:'ใกล้หรือเลยวันส่ง',title:'ใกล้หรือเลยวันส่ง',todo:'เช็กคิวหรือแจ้งลูกค้า',color:'#c62828',
    when:['ออเดอร์ที่ยังไม่ได้ส่ง (คอนเฟิร์มแล้วจนถึงพร้อมส่ง)','มีกำหนดส่งพรุ่งนี้ วันนี้ หรือเลยมาแล้วไม่เกิน 14 วัน','ดูจากข้อมูลออเดอร์โดยตรง ไม่ได้ใช้ AI'],
    not:['ออเดอร์ที่เลยกำหนดส่งเกิน 14 วัน (แสดงเป็นจำนวนท้ายรายการ)'],leaves:'เปลี่ยนสถานะเป็นส่งแล้ว หรือแก้วันกำหนดส่ง'}];
const WATCH_NOTE=[['shipped หรือ done','ส่งแล้วหรือเสร็จ'],['shipped/done','ส่งแล้วหรือเสร็จ'],['ready_to_ship','พร้อมส่ง'],['in_production','กำลังผลิต'],['design_approved','อนุมัติแบบแล้ว'],
  ['designing','กำลังออกแบบ'],['confirmed','คอนเฟิร์มแล้ว'],['inquiry','ยังไม่สั่งงาน'],['shipped','ส่งแล้ว'],['done','เสร็จ'],['unpaid','ยังไม่ชำระ'],['deposit','มัดจำแล้ว'],['paid','ชำระครบ'],['payment','การชำระเงิน'],['status','สถานะ']];
const watchNote=s=>WATCH_NOTE.reduce((a,[en,th])=>a.replace(new RegExp(en.replace(/[.*+?^${}()|[\]\\\/]/g,'\\$&'),'gi'),th),String(s||''));
const PAY_TH={paid:'ชำระครบ',deposit:'มัดจำแล้ว',unpaid:'ยังไม่ชำระ'};
const thaiTime=sec=>new Date(sec*1000).toLocaleString('th-TH',{timeZone:tz,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function openWatch(){
  S.ph='watch';
  const st={page:null,filter:null,loading:false,reading:false,readCount:0,error:'',note:''};
  const box=h('div',{class:'ordersbody full watch'});
  const reload=h('button',{type:'button','aria-label':'โหลดใหม่',onclick:()=>load()},'↻');
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'สถานะออเดอร์',h('small',null,'AI อ่านแชท')),reload),menuTabs('more'),box);
  pullRefresh(box,()=>load());
  const mine=()=>S.ph==='watch';
  // Orders to send that `late` does not list, so an order counts once in the total.
  const shipLater=p=>{const seen=new Set(p.late.map(l=>l.order_id));return (p.to_ship||[]).filter(l=>!seen.has(l.order_id))};
  const count=(k,p)=>k==='late'?p.late.length:k==='to_ship'?(p.to_ship||[]).length:p.rows.filter(r=>r.stage===k).length;
  function draw(){
    if(!mine())return;const p=st.page;
    const readBtn=h('button',{type:'button',class:'primary',disabled:!st.reading&&(!p||!p.waiting)},
      st.reading?'กำลังอ่านแชท '+st.readCount+' …':'✨ ให้ AI อ่านแชท'+(p&&p.waiting?' ('+p.waiting+')':''));
    readBtn.onclick=()=>{if(!st.reading)readChats()};
    const nodes=[h('div',{class:'meta'},'AI อ่านแชทแล้วบอกว่าร้านยังค้างอะไรลูกค้า ตรวจหลักฐานแล้วทำต่อในแชท รายการจะหายเองเมื่อออเดอร์อัปเดตแล้ว')];
    if(p){const r=p.read;const parts=['อ่านแล้ว '+r.chats+' แชท'];if(r.last_at)parts.push('ล่าสุด '+thaiTime(r.last_at));parts.push('ค่า AI รวม ฿'+Number(r.cost_thb||0).toFixed(2));
      if(p.waiting>0)parts.push('รออ่าน '+p.waiting+' แชท');nodes.push(h('div',{class:'meta'},parts.join(' · ')))}
    nodes.push(readBtn);
    if(p&&!p.waiting&&!st.reading)nodes.push(h('div',{class:'meta'},'อ่านแชทครบแล้ว จะมีแชทให้อ่านอีกเมื่อมีข้อความใหม่'));
    if(p){
      const tile=(k,t,color,n)=>{const on=st.filter===k;const b=h('button',{type:'button',class:'wtile'+(on?' on':''),style:'--c:'+color,'aria-pressed':on?'true':'false',
        onclick:()=>{st.filter=on?null:k;draw()}},h('span',null,t),h('b',null,String(n)));return b};
      nodes.push(h('div',{class:'wtiles'},tile(null,'ทั้งหมด','var(--brand)',p.rows.length+p.late.length+shipLater(p).length),...WATCH_STAGES.map(s=>tile(s.k,s.short,s.color,count(s.k,p)))));
      if(st.filter){const s=WATCH_STAGES.find(x=>x.k===st.filter);
        nodes.push(h('details',{class:'wrule',style:'--c:'+s.color},h('summary',null,'เงื่อนไข: '+s.title),
          h('div',{class:'meta'},'เข้ากลุ่มนี้เมื่อ'),h('ul',{class:'bullets'},s.when.map(x=>h('li',null,x))),
          h('div',{class:'meta'},'ไม่นับ'),h('ul',{class:'bullets'},s.not.map(x=>h('li',null,x))),
          h('div',{class:'meta'},'หายจากรายการเมื่อ: '+s.leaves),
          s.k!=='late'&&s.k!=='to_ship'?h('div',{class:'meta'},'หลักฐานในการ์ดคือข้อความจริงจากแชทที่ AI ใช้ตัดสิน ถ้าไม่ถูกต้องกด "ไม่ใช่"'):null))}
    }
    if(st.error)nodes.push(h('div',{class:'note err'},st.error));
    if(st.note)nodes.push(h('div',{class:'meta'},st.note));
    if(!p&&st.loading)nodes.push(...skel(4));
    if(p){
      const rows=p.rows.filter(r=>!st.filter||st.filter===r.stage),late=!st.filter||st.filter==='late'?p.late:[],ship=!st.filter?shipLater(p):st.filter==='to_ship'?p.to_ship||[]:[];
      if(!rows.length&&!late.length&&!ship.length)nodes.push(h('div',{class:'empty'},p.read.chats===0?'ยังไม่ได้ให้ AI อ่านแชท กด "ให้ AI อ่านแชท" ด้านบน':'ไม่มีงานค้างในกลุ่มนี้'));
      rows.forEach(r=>{const s=WATCH_STAGES.find(x=>x.k===r.stage)||WATCH_STAGES[0];
        const no=h('button',{type:'button',class:'sumbtn small'},'ไม่ใช่');
        no.onclick=async()=>{if(!confirm('AI อ่านผิด ซ่อนรายการนี้? (จะกลับมาถ้ามีข้อความใหม่ที่เข้าข่าย)'))return;no.disabled=true;
          try{await api('/v1/orders/watch/dismiss',{conversation_id:r.conversation_id,stage:r.stage});await load()}catch(e){st.error=e.message;no.disabled=false;draw()}};
        nodes.push(h('div',{class:'wcard',style:'--c:'+s.color},
          h('div',{class:'whead'},h('b',null,r.name||'ลูกค้า'),h('span',{class:'wtag'},s.short),h('small',null,thaiTime(r.evidence_at))),
          r.order_no?h('div',{class:'meta'},[r.order_no,r.order_status_label,PAY_TH[r.payment_status]].filter(Boolean).join(' · ')):null,
          h('div',{class:'wquote'},'“'+r.evidence+'”'),
          r.note?h('div',{class:'meta'},watchNote(r.note)):null,
          h('div',{class:'wfoot'},h('span',{class:'wtodo'},'ต้องทำ: '+s.todo),h('span',{class:'wbtns'},no,h('button',{type:'button',class:'sumbtn small go',onclick:()=>goWatchChat(r.conversation_id)},'เปิดแชท')))))});
      const orderCard=k=>l=>{const s=WATCH_STAGES.find(x=>x.k===k),n=l.days_late;
        nodes.push(h('div',{class:'wcard',style:'--c:'+s.color},
          h('div',{class:'whead'},h('b',null,l.name||l.order_no),h('span',{class:'wtag'},s.short),h('small',n>=-1&&n!=null?{class:'wlate'}:null,n==null?'ยังไม่กำหนดวันส่ง':n>0?'เลยวันส่ง '+n+' วัน':n===0?'ส่งวันนี้':n===-1?'ส่งพรุ่งนี้':'ส่งในอีก '+(-n)+' วัน')),
          h('div',{class:'meta'},[l.order_no,l.order_status_label,PAY_TH[l.payment_status]].filter(Boolean).join(' · ')),
          h('div',{class:'wfoot'},h('span',{class:'wtodo'},'ต้องทำ: '+s.todo+(l.ship_by?' · กำหนดส่ง '+shortDay(l.ship_by):'')),
            h('span',{class:'wbtns'},h('button',{type:'button',class:'sumbtn small'+(l.conversation_id?'':' go'),onclick:()=>{goSection('orders');openOrderDetail(l.order_id)}},'เปิดออเดอร์'),
              l.conversation_id?h('button',{type:'button',class:'sumbtn small go',onclick:()=>goWatchChat(l.conversation_id)},'เปิดแชท'):null))))};
      late.forEach(orderCard('late'));ship.forEach(orderCard('to_ship'));
      if(p.to_ship_older>0&&st.filter==='to_ship')nodes.push(h('div',{class:'meta'},'ยังมีออเดอร์ที่อนุมัติแบบแล้วอีก '+p.to_ship_older+' ออเดอร์ที่เลยวันส่งเกิน 14 วันแต่ยังไม่ปิด ส่วนใหญ่น่าจะส่งไปแล้ว ปิดได้ที่หน้าออเดอร์'));
      if(p.late_older>0&&(!st.filter||st.filter==='late'))nodes.push(h('div',{class:'meta'},'ยังมีออเดอร์อีก '+p.late_older+' ออเดอร์ที่เลยวันส่งเกิน 14 วันแต่ยังไม่ปิด ส่วนใหญ่น่าจะส่งไปแล้ว ปิดได้ที่หน้าออเดอร์'));
    }
    reload.disabled=st.loading||st.reading;
    box.replaceChildren(...nodes.filter(Boolean));
  }
  async function load(){
    st.loading=true;draw();
    try{const p=await apiGet('/v1/orders/watch');if(!mine())return;st.page=p;st.error=''}catch(e){if(mine())st.error=e.message}
    st.loading=false;draw();
  }
  // Reads chats 16 at a time until none are waiting, a round reads nothing, or the page closes.
  async function readChats(){
    st.reading=true;st.readCount=0;st.error='';st.note='';draw();let failed=0;
    try{
      for(let i=0;i<60&&mine();i++){
        const p=await apiAI('/v1/orders/watch/scan',{},AI_MS.scan);if(!mine())return;
        st.page=p;if(p.error){st.error=p.error;return}
        st.readCount+=p.scanned||0;failed+=p.failed||0;draw();
        if(!p.waiting||!p.scanned)break;
      }
      st.note='อ่านแล้ว '+st.readCount+' แชท'+(failed?' · อ่านไม่สำเร็จ '+failed+' แชท จะลองใหม่ครั้งหน้า':'');
    }catch(e){st.error=e.message}
    finally{st.reading=false;draw()}
  }
  load();
}
function goWatchChat(id){
  if(!conv(id)){toast('ไม่พบแชทนี้ในแอป ลองดึงรายการใหม่');return}
  goSection('inbox');openChat(id);
}
// ---- AI Tool (POST /v1/ai/image, migration 097): pictures in (from the phone or from the chat), a prompt (typed or from
// the team's shared presets), and the pictures the AI made. Like the Mac app, results stay on this phone only (IndexedDB,
// one list per chat).
const AI_MAX_INPUTS=4;
const aiDB=(()=>{let p=null;return ()=>p||(p=new Promise((res,rej)=>{
  const r=indexedDB.open('standbyy-ai',1);
  r.onupgradeneeded=()=>{const s=r.result.createObjectStore('images',{keyPath:'id'});s.createIndex('chat','chat')};
  r.onsuccess=()=>res(r.result);r.onerror=()=>{p=null;rej(new Error('เปิดที่เก็บรูปในเครื่องไม่ได้'))};
}))})();
async function aiStore(mode,fn){const db=await aiDB();return new Promise((res,rej)=>{const tx=db.transaction('images',mode);const out=fn(tx.objectStore('images'));
  tx.oncomplete=()=>res(out&&'result' in out?out.result:undefined);tx.onerror=tx.onabort=()=>rej(tx.error||new Error('บันทึกรูปในเครื่องไม่สำเร็จ'))})}
const aiList=chat=>aiStore('readonly',s=>s.index('chat').getAll(chat)).then(l=>(l||[]).sort((a,b)=>b.created-a.created));
const aiSave=rec=>aiStore('readwrite',s=>s.put(rec));
const aiRemove=id=>aiStore('readwrite',s=>s.delete(id));
const aiPending=[];
// JPEG no larger than 1536 px: enough for the AI, small enough to send quickly (same as the Mac app).
function aiInputJPEG(blob){return jpegFit(blob,1536)}
// Long generation: up to 170 s like the Mac app (the normal request timeout is far shorter).
function aiImageRequest(prompt,images){return authed(async()=>{
  const json=JSON.stringify({prompt,images});
  const r=await timedFetch(API+'/v1/ai/image',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.session.token},body:json,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'},170000);
  let d=null;try{d=JSON.parse(r.text)}catch(e){}
  if(!r.ok)throw new ApiError(r.status,r.status===0?'AI ใช้เวลานานเกินไป ลองอีกครั้ง':(d&&(d.message||d.error))||('ผิดพลาด ('+r.status+')'));
  return d})}
function b64Blob(b64,type){const s=atob(b64),a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return new Blob([a],{type})}
// From a chat picture's menu: the picture becomes an input of the AI Tool for this chat.
async function sendPicToAI(m){
  try{const src=m.media_id?await loadPic(m.id):m.body;const blob=await (await fetch(src,{referrerPolicy:'no-referrer'})).blob();aiPending.push(blob);openAITool()}
  catch(e){toast('ส่งรูปไป AI Tool ไม่ได้: '+e.message)}
}
async function openAITool(){
  const chat=S.open,c=conv(chat);if(!c)return;
  const st={inputs:[],prompt:'',presets:[],results:[],running:false,error:''};
  const urls=new Set();const url=b=>{const u=URL.createObjectURL(b);urls.add(u);return u};
  const close=()=>{layer.remove();urls.forEach(u=>URL.revokeObjectURL(u))};
  const layer=h('div',{class:'overlay viewer filelayer'});
  const grid=h('div',{class:'aigrid'}),status=h('div');
  const body=h('div',{class:'ordersbody full aibody'},status,grid);
  const chips=h('div',{class:'aichips'}),thumbs=h('div',{class:'aithumbs'}),count=h('small',{class:'meta'});
  const ta=h('textarea',{rows:2,maxlength:'4000',placeholder:'พิมพ์คำสั่ง หรือเลือกชุดคำสั่งด้านบน',oninput:()=>{st.prompt=ta.value;drawSend()}});
  const pick=h('input',{type:'file',accept:'image/*',multiple:true,style:'display:none',onchange:async()=>{for(const f of pick.files)await addInput(f);pick.value=''}});
  const addBtn=h('button',{type:'button',class:'aiadd','aria-label':'เพิ่มรูป',onclick:()=>pick.click()},'＋');
  const sendBtn=h('button',{type:'button',class:'aisend','aria-label':'ส่งให้ AI สร้างรูป',onclick:()=>send()},'↑');
  const editBtn=h('button',{type:'button',class:'linkbtn','aria-label':'แก้ไขชุดคำสั่ง',onclick:()=>editPresets()},'แก้ไข');
  const composer=h('div',{class:'aicomposer'},h('div',{class:'aipresets'},chips,editBtn),
    h('div',{class:'aibox'},thumbs,ta,h('div',{class:'airow'},addBtn,count,sendBtn),pick),
    h('div',{class:'meta'},'ใช้ OpenAI สร้างรูป มีค่าใช้จ่ายต่อรูป (ร้านใช้ได้ 60 รูปต่อวัน) รูปที่ได้เก็บไว้เฉพาะเครื่องนี้'));
  layer.append(h('div',{class:'pickhead'},h('b',null,'AI Tool · '+(c.customer||'ลูกค้า')),closeBtn(close,true)),body,composer);
  document.body.append(layer);
  const drawSend=()=>{const ok=!st.running&&!!st.prompt.trim();sendBtn.disabled=!ok;sendBtn.textContent=st.running?'…':'↑';
    addBtn.disabled=st.inputs.length>=AI_MAX_INPUTS||st.running;count.textContent=st.inputs.length?st.inputs.length+'/'+AI_MAX_INPUTS+' รูป':'ไม่มีรูป: AI วาดใหม่จากคำสั่ง'};
  function drawInputs(){thumbs.replaceChildren(...st.inputs.map((b,i)=>{const u=url(b);
    return h('div',{class:'aithumb'},h('img',{src:u,alt:'รูปที่ใส่ให้ AI',onclick:()=>viewPic(u)}),h('button',{type:'button',class:'aix','aria-label':'เอารูปออก',onclick:()=>{st.inputs.splice(i,1);drawInputs()}},'×'))}));
    thumbs.style.display=st.inputs.length?'':'none';drawSend()}
  async function addInput(blob){
    if(st.inputs.length>=AI_MAX_INPUTS){toast('ใส่รูปได้สูงสุด '+AI_MAX_INPUTS+' รูป');return}
    try{st.inputs.push(await aiInputJPEG(blob));drawInputs()}catch(e){toast(e.message)}
  }
  function drawChips(){chips.replaceChildren(...st.presets.map(p=>h('button',{type:'button',class:'fchip',title:p.prompt,onclick:()=>{st.prompt=ta.value=p.prompt;drawSend();ta.focus()}},p.name)))}
  function drawStatus(){status.replaceChildren(...[
    st.running?h('div',{class:'meta aibusy'},h('div',{class:'spin'}),'AI กำลังสร้างรูป อาจใช้เวลา 30–90 วินาที…'):null,
    st.error?h('div',{class:'note err'},st.error):null,
    !st.results.length&&!st.running?h('div',{class:'empty'},h('b',null,'ยังไม่มีรูปที่สร้างในแชทนี้'),h('div',{class:'meta'},'ใส่รูป (เพิ่มจากเครื่อง หรือกดค้างที่รูปในแชทแล้วเลือก ส่งไป AI Tool) เลือกชุดคำสั่ง แล้วกดส่ง')):null].filter(Boolean))}
  async function drawResults(){
    try{st.results=await aiList(chat)}catch(e){st.error=e.message}
    drawStatus();
    grid.replaceChildren(...st.results.map(r=>{const u=url(r.blob);
      const t=new Date(r.created).toLocaleTimeString('th-TH',{timeZone:tz,hour:'2-digit',minute:'2-digit'});
      return h('div',{class:'airesult'},h('img',{src:u,alt:r.prompt,onclick:()=>viewPic(u)}),
        h('div',{class:'airesfoot'},h('small',null,t),h('button',{type:'button',class:'linkbtn','aria-label':'ตัวเลือกรูปนี้',onclick:()=>resultMenu(r)},'•••')))}));
  }
  function resultMenu(r){
    const ov=h('div',{class:'overlay',style:'z-index:60',onclick:e=>{if(e.target===ov)ov.remove()}});
    const item=(t,fn,cls)=>h('button',{type:'button',class:'menuitem'+(cls?' '+cls:''),onclick:()=>{ov.remove();fn()}},t);
    ov.append(h('div',{class:'sheet'},sheetHead('รูปจาก AI',()=>ov.remove()),h('div',{class:'quote'},r.prompt),
      item('แชร์ / บันทึกรูป',()=>fileSheet({file_name:'AI-'+(c.customer||'chat').replace(/[\/\\:*?"<>|]/g,'-')+'-'+r.id+'.png'},r.blob)),
      /^line:/.test(chat)?item('ส่งรูปนี้ให้ลูกค้าในแชท',()=>{close();askSendImage(r.blob)}):null,
      item('ใช้เป็นรูปใส่ AI',()=>addInput(r.blob)),
      item('ใช้คำสั่งนี้อีกครั้ง',()=>{st.prompt=ta.value=r.prompt;drawSend()}),
      item('ลบรูปนี้',async()=>{if(!confirm('ลบรูปนี้ออกจากเครื่อง?'))return;try{await aiRemove(r.id)}catch(e){toast(e.message)}drawResults()},'danger')));
    document.body.append(ov);
  }
  async function send(){
    const text=st.prompt.trim();if(st.running||!text)return;
    st.running=true;st.error='';drawSend();drawStatus();
    try{
      const images=await Promise.all(st.inputs.map(blobB64));
      const res=await aiImageRequest(text,images);
      const made=(res&&res.images)||[];
      if(!made.length)throw new Error('AI ไม่ได้ส่งรูปกลับมา ลองอีกครั้ง');
      for(const b64 of made){const id=uuid().slice(0,8)+'-'+Date.now();await aiSave({id,chat,prompt:text,created:Date.now(),blob:b64Blob(b64,'image/png')})}
      toast('สร้างรูปแล้ว');
    }catch(e){st.error=e.message}
    finally{st.running=false;drawSend();drawResults()}
  }
  function editPresets(){
    const list=st.presets.map(p=>({...p}));
    const box=h('div',{class:'ordersbody'});const err=h('div',{class:'note err',style:'display:none'});
    const draw=()=>box.replaceChildren(...list.map((p,i)=>{
      const n=h('input',{type:'text',maxlength:'60',placeholder:'ชื่อปุ่ม',value:p.name,oninput:e=>p.name=e.target.value});
      const t=h('textarea',{rows:3,placeholder:'คำสั่งที่จะใส่ในช่องพิมพ์',oninput:e=>p.prompt=e.target.value});t.value=p.prompt;
      return h('div',{class:'ocard'},h('div',{class:'irow'},n,h('button',{type:'button',class:'linkbtn danger',onclick:()=>{list.splice(i,1);draw()}},'ลบ')),t)}),
      h('button',{type:'button',class:'sumbtn',disabled:list.length>=40,onclick:()=>{list.push({id:'p'+uuid().slice(0,8),name:'ชุดคำสั่งใหม่',prompt:''});draw()}},'＋ เพิ่มชุดคำสั่ง'));
    const save=h('button',{type:'button',class:'go'},'บันทึก'),cancel=h('button',{type:'button'},'ยกเลิก');
    const ov=h('div',{class:'overlay',style:'z-index:60'},h('div',{class:'sheet tall'},h('h2',null,'ชุดคำสั่ง AI Tool'),h('div',{class:'meta'},'ใช้ร่วมกันทั้งทีม แก้แล้วทุกเครื่องเห็นเหมือนกัน'),box,err,h('div',{class:'actions'},cancel,save)));
    cancel.onclick=()=>ov.remove();
    save.onclick=async()=>{
      err.style.display='none';
      if(list.some(p=>!p.name.trim()||!p.prompt.trim())){err.textContent='ทุกชุดคำสั่งต้องมีชื่อและคำสั่ง';err.style.display='';return}
      save.disabled=true;save.textContent='กำลังบันทึก…';
      try{st.presets=await rpc('inbox_ai_image_presets_save',{p_presets:list.map(p=>({id:p.id,name:p.name.trim(),prompt:p.prompt.trim()}))})||[];drawChips();ov.remove();toast('บันทึกชุดคำสั่งแล้ว')}
      catch(e){err.textContent=e.message;err.style.display='';save.disabled=false;save.textContent='บันทึก'}
    };
    draw();document.body.append(ov);
  }
  drawInputs();drawResults();
  while(aiPending.length)await addInput(aiPending.shift());
  try{st.presets=await rpc('inbox_ai_image_presets',{})||[];drawChips()}catch(e){}
}

// ---- chatbot (ตั้งค่า › แชทบอท): the Mac ChatbotSettings, ShadowAnswersView and LearnedAnswersView on the phone.
// GET/POST /v1/bot (owner saves settings, checked again in SQL), /v1/bot/shift (any admin), /v1/bot/rate and
// /v1/bot/teach (any admin), inbox_bot_shadow_list, /v1/bot/learned, /v1/bot/learn-block, /v1/bot/learn (owner).
const BOT_MODE_LIST=[['off','ปิด'],['shadow','โหมดเงา (ไม่ส่ง)'],['test','ทดสอบในแชทที่เลือก'],['on','เปิดทุกแชท']];
const botModeName=m=>(BOT_MODE_LIST.find(x=>x[0]===m)||[0,m])[1];
const botTopic=t=>t==='product'?'สินค้า ขนาด ราคา':t==='other'?'อื่นๆ':t;
const aiBaht=v=>!v?'฿0':'฿'+Number(v).toFixed(v<0.1?4:2);
const aiUSD=v=>!v?'$0':'$'+Number(v).toFixed(v<0.01?6:4);
const BOT_ON_WARN='บอทจะส่งคำตอบเรื่องสินค้า ขนาด และราคา หาลูกค้าจริงทันทีโดยไม่มีคนตรวจ เมื่อไม่มีแอดมินเข้าเวร (หรือระหว่างเวรถ้าเปิดไว้) แนะนำให้ทดสอบในแชทของคุณเองก่อน';
function botState(s){
  const sends=['test','on'].includes(s.mode),working=sends&&(s.admins_on_duty===0||s.answer_on_shift===true);
  const text=s.mode==='off'?'ปิดอยู่':!sends?'เสนอคำตอบให้แอดมินเท่านั้น ไม่ส่งลูกค้า':
    working?(s.mode==='test'?'กำลังตอบเอง (เฉพาะ '+(s.test_chats||[]).length+' แชทที่เลือก)':'กำลังตอบเองทุกแชท')+(s.admins_on_duty>0?' • ระหว่างเวร':''):
    'ไม่ส่งเองตอนนี้ • มีแอดมินเข้าเวร '+s.admins_on_duty+' คน (ยังเสนอคำตอบ)';
  return {text,color:working?'var(--ok)':s.mode==='off'?'var(--muted)':'var(--warn)'};
}
function botDraft(s){
  const prices={};(s.models||[]).forEach(m=>{prices[m.id]={input:m.input,cached:m.cached,output:m.output}});
  return {mode:s.mode,test_chats:(s.test_chats||[]).slice(),per_chat_daily:s.per_chat_daily??30,daily_limit:s.daily_limit??300,
    delay_seconds:s.delay_seconds??8,read_images:s.read_images??true,footer:s.footer||'',notes:s.notes||'',model:s.model||'gpt-6-luna',
    usd_thb:s.usd_thb??33,reasoning:s.reasoning||'low',history_messages:s.history_messages??20,image_hours:s.image_hours??2,
    learn_from_ratings:s.learn_from_ratings??true,learn_from_admins:s.learn_from_admins??false,fallback_text:s.fallback_text||'',
    fallback_hours:s.fallback_hours??24,quiet_minutes:s.quiet_minutes??30,draft_model:s.draft_model||'gpt-6-luna',prices};
}
// A typical text reply: about 3,000 tokens in (half of them cached) and 400 out.
const botEstimate=(p,rate)=>p?(1500*p.input+1500*p.cached+400*p.output)/1e6*rate:0;
function botSummary(s){
  const n=[(s.recent||[]).length+' รายการล่าสุด'],r=s.ratings;
  if(r&&r.good+r.bad>0)n.push('👍 '+r.good+'  👎 '+r.bad+' ใน 90 วัน');
  if(s.taught>0)n.push('สอนแล้ว '+s.taught+' ข้อ');
  return n.join(' · ');
}
const BOT_STATE_TH={sent:'ตอบแล้ว',skipped:'ไม่ตอบ',suggested:'เสนอแอดมิน',thinking:'กำลังตอบ',sending:'กำลังตอบ',uncertain:'ไม่แน่ใจว่าส่งถึง'};
const BOT_STATE_C={sent:'var(--ok)',suggested:'#1565c0',skipped:'var(--muted)',thinking:'var(--muted)',sending:'var(--muted)'};
function botBubble(who,text,tint){return h('div',{class:'bbub'+(tint?' tint':'')},h('small',null,who),h('div',null,text))}

async function openBotSettings(onClosed){
  const owner=S.session.role==='owner';
  const st={s:null,saved:null,d:null,busy:false,error:'',open:new Set(),acting:new Set(),timer:null};
  const layer=h('div',{class:'overlay viewer filelayer'});
  const close=()=>{clearInterval(st.timer);layer.remove();onClosed&&onClosed()};
  const head=h('div',{class:'ocard'}),form=h('div',{class:'botform'}),cost=h('div'),actBox=h('div',{class:'ocard'});
  const body=h('div',{class:'ordersbody full aibody'},head,form,cost,actBox);
  const bar=h('div',{class:'botbar'});
  layer.append(h('div',{class:'pickhead'},h('b',null,'แชทบอท AI'),closeBtn(close,true)),body,bar);
  document.body.append(layer);
  const dirty=()=>!!st.d&&JSON.stringify(st.d)!==JSON.stringify(st.saved);
  const invalid=()=>{const d=st.d;
    if(d.mode==='test'&&!d.test_chats.length)return 'เลือกแชททดสอบอย่างน้อย 1 แชท';
    if(d.footer.length>200)return 'ข้อความท้ายยาวเกิน 200 ตัวอักษร';
    if(d.notes.length>3000)return 'ข้อมูลร้านยาวเกิน 3000 ตัวอักษร';
    if(d.fallback_text.length>500)return 'ข้อความแทนการเงียบยาวเกิน 500 ตัวอักษร';
    const okp=Object.values(d.prices).every(p=>[p.input,p.cached,p.output].every(v=>Number.isFinite(v)&&v>=0&&v<=1000));
    if(!okp||!(d.usd_thb>=1&&d.usd_thb<=1000))return 'ราคาต้องอยู่ระหว่าง 0–1000 และอัตราแลกเปลี่ยน 1–1000';
    return ''};
  function drawBar(){
    if(!owner||!dirty()){bar.replaceChildren();bar.style.display='none';return}
    bar.style.display='';const why=invalid();
    bar.replaceChildren(h('div',{class:'botbarmsg'+(st.error||why?' err':'')},st.error||why||'ยังไม่บันทึก'),
      h('button',{type:'button',class:'linkbtn',disabled:st.busy,onclick:()=>{st.d=JSON.parse(JSON.stringify(st.saved));st.error='';drawForm();drawBar()}},'คืนค่า'),
      h('button',{type:'button',class:'primary small',disabled:st.busy||!!why,onclick:save},st.busy?'กำลังบันทึก…':'บันทึก'));
  }
  const changed=()=>{st.error='';drawBar()};
  // Form controls: each writes into the draft and only redraws the save bar, so typing keeps its place.
  const num=(k,min,max,unit)=>{const i=h('input',{type:'number',inputmode:'numeric',min:String(min),max:String(max),value:String(st.d[k]),class:'qtyin',disabled:!owner,
    onchange:()=>{let v=Math.round(Number(i.value));if(!Number.isFinite(v))v=st.saved[k];v=Math.min(max,Math.max(min,v));i.value=String(v);st.d[k]=v;changed()}});
    return h('div',{class:'botnum'},i,h('span',null,unit))};
  const row=(label,ctl)=>h('div',{class:'botrow'},h('span',null,label),ctl);
  const sel=(k,opts,onPick)=>{const s=h('select',{disabled:!owner,onchange:()=>{st.d[k]=s.value;changed();onPick&&onPick()}},
    ...opts.map(([v,l])=>h('option',{value:v,selected:st.d[k]===v},l)));return s};
  const sw=(k,title,desc)=>{const c=h('input',{type:'checkbox',checked:!!st.d[k],disabled:!owner,onchange:()=>{st.d[k]=c.checked;changed();onSw&&onSw()}});let onSw=null;
    const el=h('label',{class:'chk botsw'},c,h('span',null,h('b',null,title),desc?h('small',null,desc):null));el.onSw=f=>{onSw=f};return el};
  const area=(k,max,rows,ph)=>{const cnt=h('small',{class:'meta'});const t=h('textarea',{rows,maxlength:String(max+200),placeholder:ph||'',disabled:!owner,
    oninput:()=>{st.d[k]=t.value;upd();changed()}});t.value=st.d[k];
    const upd=()=>{cnt.textContent=t.value.length+'/'+max;cnt.classList.toggle('over',t.value.length>max)};upd();return {t,cnt,upd}};
  const hint=t=>h('div',{class:'meta'},t);
  const card=(title,...kids)=>h('div',{class:'ocard'},h('b',null,title),...kids.filter(Boolean));
  function drawHead(){
    const s=st.s,b=botState(s);
    head.replaceChildren(...[h('div',{class:'botstate'},h('i',{style:'background:'+b.color}),h('span',null,'สถานะ: '+b.text)),
      h('div',{class:'kv'},h('span',null,'โหมด'),h('b',null,botModeName(s.mode))),
      h('div',{class:'kv'},h('span',null,'ตอบไปแล้ว'),h('b',null,s.sent_today+' ข้อความใน 24 ชม.')),
      hint('เสนอคำตอบให้แอดมินทุกข้อความ และตอบเรื่องสินค้าเองเมื่อไม่มีแอดมินเข้าเวร • บอทตอบข้อความตัวอักษรและรูปภาพ ใช้ข้อมูลร้านและราคาจากตารางสินค้า ถ้าตอบไม่ได้หรือต้องให้แอดมินประเมินจะไม่ตอบ'),
      owner?null:h('div',{class:'meta warn'},'เฉพาะเจ้าของร้านเปลี่ยนการตั้งค่าแชทบอทได้ (การตอบระหว่างเวรเปลี่ยนได้ทุกคน)')].filter(Boolean));
  }
  function drawForm(){
    const s=st.s,d=st.d;
    // การทำงาน
    const tests=h('div');
    const drawTests=()=>{if(d.mode!=='test'){tests.replaceChildren();return}
      const name=id=>{const c=conv(id);return c?(c.customer||'ลูกค้า'):'แชทที่ไม่อยู่ในรายการ'};
      tests.replaceChildren(h('div',{class:'botrow col'},h('span',null,'แชททดสอบ'),
        h('div',{class:'aichips wrap'},...d.test_chats.map(id=>h('span',{class:'fchip on'},name(id),owner?h('button',{type:'button',class:'chipx','aria-label':'เอาแชทนี้ออก',onclick:()=>{d.test_chats=d.test_chats.filter(x=>x!==id);drawTests();changed()}},'×'):null)),
          owner?h('button',{type:'button',class:'fchip',onclick:()=>pickTestChats(d,()=>{drawTests();changed()})},d.test_chats.length?'เพิ่ม/เอาออก…':'เลือกแชท…'):null)),
        hint('บอทจะตอบเฉพาะแชทที่เลือก (ไม่เกิน 20 แชท) เช่น แชท LINE ของคุณและทีมงาน'))};
    const shift=h('input',{type:'checkbox',checked:s.answer_on_shift===true,disabled:typeof s.answer_on_shift!=='boolean',onchange:async()=>{
      const on=shift.checked;shift.disabled=true;
      try{apply(await api('/v1/bot/shift',{on}),true);toast(on?'บอทตอบเรื่องสินค้าระหว่างเวรแล้ว':'บอทหยุดตอบระหว่างเวรแล้ว')}
      catch(e){shift.checked=!on;toast('เปลี่ยนการตอบระหว่างเวรไม่สำเร็จ: '+e.message)}
      shift.disabled=false}});
    // โมเดล
    const models=s.models||[],keys=s.keys||{};
    const mlabel=m=>m.name+' — '+m.note+(keys[m.provider||'openai']===false?' (ยังไม่ได้ใส่ API key)':'');
    const modelBox=h('div');
    const drawModel=()=>{
      const picked=models.find(m=>m.id===d.model),p=d.prices[d.model];
      const warns=[...new Set([d.model,d.draft_model])].sort().map(id=>models.find(m=>m.id===id)).filter(m=>m&&keys[m.provider||'openai']===false)
        .map(m=>h('div',{class:'meta warn'},'⚠︎ ยังไม่ได้ใส่ API key ของ '+(m.provider==='deepseek'?'DeepSeek':'OpenAI')+' ที่เซิร์ฟเวอร์ '+m.name+' จะยังไม่ทำงาน'));
      const price=f=>{const i=h('input',{type:'number',inputmode:'decimal',step:'any',min:'0',max:'1000',value:p?String(p[f]):'',class:'qtyin wide',disabled:!owner||!p,
        oninput:()=>{if(!p)return;p[f]=i.value===''?NaN:Number(i.value);est();changed()}});return h('div',{class:'botnum'},i,h('span',null,'USD / 1 ล้านโทเคน'))};
      const estEl=h('div',{class:'meta'}),def=h('div');
      const est=()=>{estEl.textContent='ประมาณ '+aiBaht(botEstimate(d.prices[d.model],d.usd_thb))+' ต่อข้อความ (ข้อความทั่วไป ไม่มีรูป)';
        const custom=picked&&p&&(p.input!==picked.default_input||p.cached!==picked.default_cached||p.output!==picked.default_output);
        def.replaceChildren(...(custom&&owner?[h('button',{type:'button',class:'linkbtn',onclick:()=>{d.prices[picked.id]={input:picked.default_input,cached:picked.default_cached,output:picked.default_output};drawModel();changed()}},'ใช้ราคาที่ประกาศ')]:[]))};
      const rate=h('input',{type:'number',inputmode:'decimal',step:'any',min:'1',max:'1000',value:String(d.usd_thb),class:'qtyin wide',disabled:!owner,
        oninput:()=>{d.usd_thb=rate.value===''?NaN:Number(rate.value);est();changed()}});
      modelBox.replaceChildren(...[...warns,
        picked&&picked.vision===false&&d.read_images?hint(picked.name+' อ่านรูปไม่ได้ บอทจะไม่ตอบเมื่อลูกค้าส่งรูปมาเป็นข้อความล่าสุด'):null,
        hint('ราคาด้านล่างเป็นของโมเดลแชทบอท'),
        row('ข้อความที่ส่งให้ AI',price('input')),row('ข้อความซ้ำที่ AI จำไว้',price('cached')),row('คำตอบของ AI',price('output')),
        estEl,def,row('อัตราแลกเปลี่ยน',h('div',{class:'botnum'},rate,h('span',null,'บาท / 1 USD'))),
        hint('ราคาเริ่มต้นเป็นราคาที่ OpenAI และ DeepSeek ประกาศ (DeepSeek ใช้ราคาช่วงเร่งด่วน นอกช่วงนั้นจ่ายจริงครึ่งเดียว) แก้ได้เมื่อราคาหรือค่าเงินเปลี่ยน • ต้นทุนคิดตามโมเดลที่ใช้ตอบจริง และต้นทุนที่บันทึกไปแล้วไม่เปลี่ยนตาม')].filter(Boolean));
      est()};
    const fb=area('fallback_text',500,3,'ไม่ส่งอะไร (เว้นว่าง)');
    const sample=h('button',{type:'button',class:'linkbtn',onclick:()=>{fb.t.value=d.fallback_text='ขอบคุณที่ทักมาค่ะ 🙏 เรื่องนี้ขอให้แอดมินตรวจสอบก่อนนะคะ แอดมินจะรีบตอบกลับเมื่อเข้าเวรค่ะ';fb.upd();sampleShow();changed()}},'ใช้ข้อความตัวอย่าง');
    const sampleShow=()=>{sample.style.display=owner&&!d.fallback_text?'':'none'};fb.t.addEventListener('input',sampleShow);sampleShow();
    const foot=area('footer',200,1,'ไม่ใส่ข้อความท้าย'),notes=area('notes',3000,6);
    const readSw=sw('read_images','อ่านรูปของลูกค้า','เทียบกับรูปผลงานของร้านเพื่อบอกประเภทสินค้า');readSw.onSw(drawModel);
    form.replaceChildren(
      card('การทำงาน',row('โหมด',sel('mode',BOT_MODE_LIST.map(([v,l])=>[v,v==='shadow'?'เงา (ไม่ส่ง)':l]),()=>{drawTests()})),
        hint('ทุกโหมดยกเว้นปิด บอทคิดคำตอบให้ทุกข้อความของลูกค้าแล้วเสนอไว้ข้างช่องพิมพ์ (เสียค่า AI ทุกครั้ง) • โหมดเงาไม่ส่งถึงลูกค้าเลย • ทดสอบและเปิดทุกแชทส่งเองเฉพาะเรื่องที่ตั้งไว้ด้านล่าง'),
        h('div',{class:'kv'},h('span',null,'เรื่องที่บอทส่งเองได้'),h('b',null,'สินค้า ขนาด ราคา')),
        hint('รวมการถามกลับว่าลูกค้าต้องการแบบหรือขนาดไหน • เรื่องอื่น เช่น ค่าส่ง ระยะเวลาผลิต การชำระเงิน บอทเก็บเป็นคำตอบที่เสนอให้แอดมิน ไม่ส่งเอง'),
        tests,
        h('label',{class:'chk botsw'},shift,h('span',null,h('b',null,'ให้บอทตอบเรื่องสินค้าเองระหว่างที่แอดมินเข้าเวรด้วย'),h('small',null,'แอดมินทุกคนเปิดปิดได้ (บันทึกทันที) • ปิดอยู่: เมื่อมีแอดมินเข้าเวร บอทไม่ส่งเอง แค่เสนอคำตอบข้างช่องพิมพ์')))),
      card('จำนวนข้อความ',row('ตอบสูงสุดต่อแชท',num('per_chat_daily',1,200,'ข้อความ / 24 ชม.')),row('รับตอบเองสูงสุดทั้งร้าน',num('daily_limit',1,2000,'ครั้ง / 24 ชม.')),
        hint('ครบจำนวนแล้วบอทจะหยุดส่งเองในแชทนั้น (หรือทั้งร้าน) จนครบ 24 ชั่วโมง แต่ยังเสนอคำตอบให้แอดมิน • นับเฉพาะครั้งที่บอทอาจส่งเอง ไม่นับคำตอบที่เสนอแอดมินอย่างเดียว')),
      card('การตอบ',row('รอลูกค้าพิมพ์จบ',num('delay_seconds',3,60,'วินาที ก่อนตอบ')),readSw),
      card('ความฉลาดของบอท',row('ระดับการคิด',sel('reasoning',[['low','ต่ำ — ตอบเร็ว ถูกที่สุด'],['medium','กลาง — คิดละเอียดขึ้น'],['high','สูง — ช้าและแพงที่สุด']])),
        row('ดูรูปลูกค้าย้อนหลัง',num('image_hours',1,72,'ชั่วโมง (สูงสุด 3 รูป)')),
        sw('learn_from_ratings','เรียนรู้จากคะแนนที่แอดมินให้','👍/👎 ล่าสุด 90 วัน อย่างละไม่เกิน 5 ข้อ'),
        sw('learn_from_admins','เรียนรู้จากคำตอบของแอดมินที่ผ่านเกณฑ์','คัดอัตโนมัติ ไม่ต้องอนุมัติทีละข้อ ดูหรือเอาออกได้ที่คลังคำตอบ'),
        hint('คิดละเอียดขึ้นช่วยคำถามซับซ้อน แต่ตอบช้าลงและใช้โทเคนมากขึ้น • บอทอ่านแชททั้งหมดของลูกค้าพร้อมเวลาก่อนตอบทุกครั้ง • คะแนน 👎 พร้อมเหตุผลช่วยบอกบอทว่าไม่ควรตอบแบบไหน')),
      card('เมื่อบอทตอบไม่ได้',h('label',{class:'fld'},h('span',null,'ข้อความที่ส่งแทนการเงียบ'),fb.t),h('div',{class:'botcount'},fb.cnt,sample),
        row('ส่งซ้ำในแชทเดิมได้ทุก',num('fallback_hours',1,72,'ชั่วโมง')),
        hint('เมื่อ AI ตอบไม่ได้หรือไม่ควรตอบ (เช่น งานเร่ง ขนาดพิเศษ) บอทจะส่งข้อความนี้แทนการเงียบ ส่งตามที่เขียนไว้โดยไม่ต่อข้อความท้าย • ส่งเฉพาะช่วงที่บอททำงาน และนับรวมในจำนวนข้อความต่อแชท')),
      card('เมื่อแอดมินเพิ่งตอบ',row('บอทเงียบหลังแอดมินตอบ',num('quiet_minutes',0,1440,'นาที (0 = ไม่ใช้)')),
        hint('ถ้าแอดมินตอบลูกค้าคนนี้ไว้ภายในเวลานี้ บอทจะไม่ตอบแทรก แม้ตอนนั้นไม่มีใครเข้าเวร (เช่น แอดมินตอบจากมือถือ) • นับเฉพาะข้อความที่ส่งผ่านแอป ข้อความที่ส่งจาก LINE OA โดยตรงไม่นับ')),
      card('ข้อความท้ายคำตอบ',foot.t,h('div',{class:'botcount'},foot.cnt),hint('บอกลูกค้าว่าเป็นข้อความอัตโนมัติ เว้นว่างได้')),
      card('ข้อมูลร้านเพิ่มเติมให้บอทใช้ตอบ',notes.t,h('div',{class:'botcount'},notes.cnt),hint('เช่น ที่ตั้งร้าน วิธีเดินทาง ช่องทางชำระเงิน คำถามที่พบบ่อย • ไม่ต้องใส่ราคา บอทใช้ราคาจากตารางสินค้าเท่านั้น')),
      card('โมเดล AI และราคาสำหรับคิดต้นทุน',row('แชทบอท',sel('model',models.map(m=>[m.id,mlabel(m)]),drawModel)),
        row('ร่างคำตอบ AI',sel('draft_model',models.map(m=>[m.id,mlabel(m)]),drawModel)),modelBox));
    drawTests();drawModel();
  }
  function drawCost(){
    const c=st.s.cost;if(!c){cost.replaceChildren();return}
    const tile=(t,x)=>h('div',{class:'wtile',style:'--c:var(--brand)'},h('small',null,t),h('b',null,aiBaht(x.thb)),h('small',null,aiUSD(x.usd)+' • '+x.calls+' ครั้ง'));
    cost.replaceChildren(card('ต้นทุน AI ของแชทบอท',hint('นับทุกครั้งที่เรียก AI รวมครั้งที่บอทไม่ตอบ'),
      h('div',{class:'wtiles'},tile('24 ชั่วโมง',c.day),tile('30 วัน',c.month),tile('ทั้งหมด',c.all)),
      hint('คิดจากจำนวนโทเคนที่ OpenAI แจ้งกลับมา × ราคาที่ตั้งไว้ ยอดจริงดูได้ที่หน้า Billing ของ OpenAI • ไม่รวมการร่างคำตอบให้แอดมิน')));
  }
  function drawActivity(){
    const s=st.s,rows=s.recent||[];
    actBox.replaceChildren(h('b',null,'ข้อความที่บอทตอบ'),hint(botSummary(s)),
      h('div',{class:'botbtns'},h('button',{type:'button',class:'sumbtn small',onclick:()=>openShadowAnswers(close)},'👁 คำตอบโหมดเงาทั้งหมด'),
        h('button',{type:'button',class:'sumbtn small',onclick:()=>openLearnedAnswers(owner,close)},'📚 คลังคำตอบที่บอทเรียนรู้')),
      ...(rows.length?rows.map(actRow):[hint('ยังไม่มีข้อความที่บอทรับ')]));
  }
  function actRow(r){
    const open=st.open.has(r.id),busy=st.acting.has(r.id),q=r.kind==='image'?'ส่งรูป':r.question;
    const tag=(t,c)=>h('span',{class:'wtag',style:'--c:'+c},t);
    const top=h('button',{type:'button',class:'bothead',onclick:()=>{open?st.open.delete(r.id):st.open.add(r.id);drawActivity()}},
      h('span',{class:'chev'+(open?' on':'')},'›'),h('b',null,r.customer),h('span',{class:'q'},q));
    const tags=h('div',{class:'bottags'},h('small',null,thaiTime(r.created)),r.cost_thb!=null?h('small',{class:'cost'},aiBaht(r.cost_thb)):null,
      r.suggestion!=null?tag('สอนแล้ว','var(--ok)'):null,r.state==='sent'&&r.send_path==='push'?tag('ใช้โควตา LINE','var(--warn)'):null,
      tag(r.fallback===true&&r.state==='sent'?'ส่งข้อความสำรอง':(BOT_STATE_TH[r.state]||'ส่งไม่สำเร็จ'),BOT_STATE_C[r.state]||'var(--danger)'));
    const actions=['sent','skipped','suggested'].includes(r.state)?h('div',{class:'botacts'},...[
      r.state==='sent'?h('small',{class:'meta'},'คำตอบนี้ดีไหม'):null,
      r.state==='sent'?h('button',{type:'button',class:'thumb'+(r.rating===1?' on good':''),disabled:busy,'aria-label':'คำตอบดี',onclick:()=>rate(r,r.rating===1?null:1)},'👍'):null,
      r.state==='sent'?h('button',{type:'button',class:'thumb'+(r.rating===-1?' on bad':''),disabled:busy,'aria-label':'คำตอบไม่ดี',onclick:()=>r.rating===-1?rate(r,null):badSheet(r)},'👎'):null,
      h('button',{type:'button',class:'linkbtn',disabled:busy,onclick:()=>teachSheet(r)},r.suggestion==null?'🎓 สอนบอทว่าควรตอบอะไร':'🎓 แก้คำตอบที่สอน'),
      busy?h('div',{class:'spin'}):null].filter(Boolean)):null;
    const detail=open?h('div',{class:'botdetail'},...[
      botBubble('ลูกค้า',r.kind==='image'?'[รูปภาพ]':r.question,false),
      r.state==='sent'&&r.reply?botBubble('บอท',r.reply,true):null,
      r.proposal?botBubble('บอทเสนอ (ไม่ได้ส่ง)',r.proposal,true):null,
      r.admin_reply?botBubble('แอดมินตอบ',r.admin_reply,false):null,
      r.topic?hint('🏷 เรื่อง: '+botTopic(r.topic)+(r.live===false?' • ไม่ส่งลูกค้า (เงา)':'')+(r.send_path==='push'?' • ส่งแบบ push (นับโควตา LINE)':r.send_path==='reply'?' • ส่งแบบ reply (ฟรี)':'')):null,
      r.reason?hint('ⓘ '+r.reason):null,
      r.suggestion!=null?h('div',{class:'bbub taught'},h('small',null,'คำตอบที่แอดมินสอน'),h('div',null,r.suggestion)):null,
      r.rating===-1&&r.rating_note?h('div',{class:'meta',style:'color:var(--danger)'},'👎 แอดมินบอกว่า: '+r.rating_note):null,
      r.cost_thb!=null&&r.cost_usd!=null?hint('ต้นทุน '+aiBaht(r.cost_thb)+' ('+aiUSD(r.cost_usd)+') • ส่งให้ AI '+(r.input_tokens||0).toLocaleString('en-US')+' โทเคน (จำไว้ '+(r.cached_tokens||0).toLocaleString('en-US')+') • AI ตอบ '+(r.output_tokens||0).toLocaleString('en-US')+' โทเคน'+(r.model?' • '+r.model:''))
        :hint('ไม่มีข้อมูลต้นทุน (ก่อนเริ่มเก็บ หรือไม่ได้เรียก AI)')].filter(Boolean)):null;
    return h('div',{class:'botact'},...[top,tags,actions,detail].filter(Boolean));
  }
  async function act(r,fn){
    st.acting.add(r.id);drawActivity();
    try{const fresh=await fn();apply(fresh&&fresh.recent?fresh:await apiGet('/v1/bot'),true)}
    catch(e){toast(e.message)}
    finally{st.acting.delete(r.id);drawActivity()}
  }
  const rate=(r,v,note,teach)=>act(r,async()=>{
    let fresh=await api('/v1/bot/rate',{id:r.id,rating:v,note:(note||'').trim()});
    if(teach!=null)fresh=await api('/v1/bot/teach',{id:r.id,answer:teach.trim()});
    return fresh});
  const teachNow=(r,answer)=>act(r,()=>api('/v1/bot/teach',{id:r.id,answer:answer.trim()}));
  function answerBox(r){
    const t=h('textarea',{rows:4,placeholder:'คำตอบที่บอทควรตอบ'});t.value=r.suggestion||'';
    const cnt=h('div',{class:'meta'});const upd=()=>{cnt.textContent=t.value.length+'/1000 • บอทจะใช้คำตอบนี้เป็นตัวอย่างเมื่อมีคนถามเรื่องคล้ายกัน ไม่ต้องใส่ราคา บอทใช้ราคาจากตารางสินค้า';cnt.classList.toggle('over',t.value.length>1000)};
    t.addEventListener('input',upd);upd();return {t,cnt}}
  function badSheet(r){
    const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>ov.remove();
    const note=h('textarea',{rows:2,placeholder:'เช่น ห้ามรับปากวันส่ง / ควรถามขนาดก่อน (ไม่ใส่ก็ได้)'}),nc=h('div',{class:'meta'});
    const a=answerBox(r);
    const ok=h('button',{type:'button',class:'primary',onclick:()=>{done();rate(r,-1,note.value,a.t.value!==(r.suggestion||'')?a.t.value:null)}},'บันทึก 👎');
    const upd=()=>{nc.textContent=note.value.length+'/300';ok.disabled=note.value.length>300||a.t.value.length>1000};note.addEventListener('input',upd);a.t.addEventListener('input',upd);upd();
    ov.append(h('div',{class:'sheet'},sheetHead('คำตอบนี้ไม่ดีเพราะอะไร',done),note,nc,h('b',null,'คำตอบที่ควรตอบ (ไม่ใส่ก็ได้)'),a.t,a.cnt,ok));
    ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);note.focus();
  }
  function teachSheet(r){
    const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>ov.remove();
    const a=answerBox(r);
    const ok=h('button',{type:'button',class:'primary',onclick:()=>{done();teachNow(r,a.t.value)}},'บันทึก');
    const upd=()=>{ok.disabled=!a.t.value.trim()||a.t.value.length>1000};a.t.addEventListener('input',upd);upd();
    ov.append(h('div',{class:'sheet'},...[sheetHead('บอทควรตอบคำถามนี้ว่าอะไร',done),h('div',{class:'meta'},r.kind==='image'?'[รูปภาพ]':r.question),a.t,a.cnt,ok,
      r.suggestion!=null?h('button',{type:'button',class:'linkbtn danger',onclick:()=>{done();teachNow(r,'')}},'ลบคำตอบที่สอน'):null].filter(Boolean)));
    ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);a.t.focus();
  }
  // A fresh status keeps an unsaved draft, like the Mac app; it redraws the form only when nothing is being edited.
  function apply(fresh,keepForm){
    const was=dirty();st.s=fresh;st.saved=botDraft(fresh);
    if(!was||!owner){st.d=botDraft(fresh);if(!(keepForm&&form.contains(document.activeElement)))drawForm()}
    drawHead();drawCost();drawActivity();drawBar();
  }
  async function load(){
    try{apply(await apiGet('/v1/bot'),true)}
    catch(e){if(!st.s)head.replaceChildren(h('b',null,'แชทบอท AI'),h('div',{class:'note err'},'โหลดสถานะแชทบอทไม่สำเร็จ: '+e.message),h('button',{type:'button',class:'linkbtn',onclick:load},'ลองใหม่'))}
  }
  async function save(){
    if(st.busy)return;
    if(st.d.mode==='on'&&st.s.mode!=='on'&&!confirm('เปิดแชทบอทกับลูกค้าทุกคน?\n\n'+BOT_ON_WARN))return;
    st.busy=true;st.error='';drawBar();
    try{const fresh=await api('/v1/bot',{settings:st.d});st.busy=false;st.d=null;st.saved=null;apply(fresh);toast('บันทึกการตั้งค่าแชทบอทแล้ว')}
    catch(e){st.busy=false;st.error=e.message;drawBar()}
  }
  head.replaceChildren(h('b',null,'แชทบอท AI'),h('div',{class:'empty small'},'กำลังโหลด…'));bar.style.display='none';
  await load();
  st.timer=setInterval(()=>{if(document.body.contains(layer)&&!document.hidden)load()},15000);
}
// Test mode chats: LINE chats only, at most 20, searchable.
function pickTestChats(d,onDone){
  const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>{ov.remove();onDone()};
  const chats=((S.state&&S.state.conversations)||[]).filter(c=>c.id.startsWith('line:')).sort((a,b)=>(a.customer||'').localeCompare(b.customer||'','th'));
  const q=h('input',{type:'search',placeholder:'ค้นหาชื่อลูกค้า',oninput:()=>draw()}),list=h('div',{class:'botpick'}),cnt=h('small',{class:'meta'});
  function draw(){
    const s=q.value.trim().toLowerCase(),m=chats.filter(c=>!s||(c.customer||'').toLowerCase().includes(s));
    cnt.textContent=d.test_chats.length+'/20';
    list.replaceChildren(...(m.length?m.map(c=>{const on=d.test_chats.includes(c.id);
      const cb=h('input',{type:'checkbox',checked:on,disabled:!on&&d.test_chats.length>=20,onchange:()=>{
        if(cb.checked){if(d.test_chats.length<20)d.test_chats.push(c.id)}else d.test_chats=d.test_chats.filter(x=>x!==c.id);draw()}});
      return h('label',{class:'chk'},cb,c.customer||'ลูกค้า')}):[h('div',{class:'meta'},'ไม่พบแชท')]));
  }
  ov.append(h('div',{class:'sheet tall'},sheetHead('เลือกแชททดสอบ',done),h('div',{class:'kv'},h('span',null,'เลือกได้ไม่เกิน 20 แชท'),cnt),q,list,
    h('button',{type:'button',class:'primary',onclick:done},'เสร็จ')));
  ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);draw();
}
// Every answer the bot thought of without sending, beside the first thing an admin replied (inbox_bot_shadow_list).
function openShadowAnswers(closeParent){
  const st={rows:[],page:null,topic:'',busy:false,more:true,error:''};
  const layer=h('div',{class:'overlay viewer filelayer',style:'z-index:55'}),close=()=>layer.remove();
  const top=h('div',{class:'ocard'}),list=h('div',{class:'botlist'}),moreBox=h('div');
  layer.append(h('div',{class:'pickhead'},h('b',null,'คำตอบโหมดเงา'),closeBtn(close,true)),h('div',{class:'ordersbody full aibody'},top,list,moreBox));
  document.body.append(layer);
  const sel=h('select',{onchange:()=>{st.topic=sel.value;load(true)}});
  function draw(){
    const p=st.page;
    sel.replaceChildren(h('option',{value:''},'ทุกหมวด'),...((p&&p.topics)||[]).map(t=>h('option',{value:t.topic,selected:st.topic===t.topic},botTopic(t.topic)+' ('+t.count+')')));
    top.replaceChildren(...[p?h('div',{class:'kv'},h('span',null,p.total+' รายการ'),h('b',null,'แอดมินตอบแล้ว '+p.answered)):null,sel,
      h('div',{class:'meta'},'คำตอบที่บอทคิดไว้แต่ไม่ได้ส่งถึงลูกค้า เทียบกับข้อความแรกที่แอดมินตอบหลังจากนั้น'),
      st.error?h('div',{class:'note err'},st.error):null].filter(Boolean));
    list.replaceChildren(...(st.rows.length?st.rows.map(r=>h('div',{class:'ocard'},
      h('div',{class:'bothead2'},h('b',null,r.customer),r.topic?h('span',{class:'wtag',style:'--c:'+(r.topic==='product'?'var(--ok)':'#1565c0')},botTopic(r.topic)):null,
        h('small',{class:'meta'},(r.cost_thb!=null?aiBaht(r.cost_thb)+' • ':'')+thaiTime(r.created))),
      botBubble('ลูกค้า',r.kind==='image'?'[รูปภาพ]':r.question,false),botBubble('บอทเสนอ',r.proposal,true),
      h('div',{style:r.admin_reply==null?'opacity:.6':''},botBubble('แอดมินตอบ',r.admin_reply??'ยังไม่มีแอดมินตอบ',false)),
      h('button',{type:'button',class:'linkbtn',onclick:()=>{close();closeParent&&closeParent();goWatchChat(r.conversation_id)}},'เปิดแชท ›')))
      :[st.busy?h('div',{class:'spin'}):h('div',{class:'empty small'},'ยังไม่มีคำตอบโหมดเงา')]));
    moreBox.replaceChildren(...(st.more&&st.rows.length?[h('button',{type:'button',class:'sumbtn small',disabled:st.busy,onclick:()=>load(false)},st.busy?'กำลังโหลด…':'โหลดเพิ่ม')]:[]));
  }
  async function load(reset){
    st.busy=true;st.error='';if(reset)st.rows=[];draw();
    try{
      const b={p_limit:50};if(!reset&&st.rows.length)b.p_before=st.rows[st.rows.length-1].created;if(st.topic)b.p_topic=st.topic;
      const p=await rpc('inbox_bot_shadow_list',b);
      st.rows=reset?p.rows:st.rows.concat(p.rows);if(reset||!st.page)st.page=p;st.more=p.rows.length===50;
    }catch(e){st.error=e.message||'โหลดไม่สำเร็จ กรุณาลองใหม่'}
    st.busy=false;draw();
  }
  load(true);
}
// The answer bank: what the bot learned from admins without per-item approval; any admin takes one out (/v1/bot/learned).
function openLearnedAnswers(owner,closeParent){
  const st={page:null,busy:false,judging:false,error:'',note:'',open:new Set()};
  const layer=h('div',{class:'overlay viewer filelayer',style:'z-index:55'}),close=()=>layer.remove();
  const top=h('div',{class:'ocard'}),list=h('div',{class:'botlist'});
  layer.append(h('div',{class:'pickhead'},h('b',null,'คลังคำตอบที่บอทเรียนรู้'),closeBtn(close,true)),h('div',{class:'ordersbody full aibody'},top,list));
  document.body.append(layer);
  const pct=(y,t)=>t>0?Math.round(y/t*100)+'%':'–';
  const tag=(t,c)=>h('span',{class:'wtag',style:'--c:'+c},t);
  function draw(){
    const p=st.page;
    const sum=p?h('div',{class:'bottags'},...[tag('ใช้ได้ '+p.learned+' ข้อ','var(--ok)'),tag('คัดออก '+p.rejected+' ข้อ','var(--muted)'),
      p.waiting>0?tag('รอคัด '+p.waiting+' ข้อ','var(--warn)'):null,
      p.agree.yes+p.agree.no>0?tag('บอทตอบตรงกับแอดมิน '+pct(p.agree.yes,p.agree.yes+p.agree.no)+' ('+p.agree.yes+'/'+(p.agree.yes+p.agree.no)+')','#1565c0'):null,
      h('small',{class:'meta'},'ค่า AI คัด '+aiBaht(p.cost_thb))].filter(Boolean)):null;
    const topics=p&&p.topics&&p.topics.length?h('div',{class:'bottopics'},h('small',{class:'meta'},'บอทตอบตรงกับแอดมินรายหมวด (นับเฉพาะข้อที่แอดมินตอบคำถามนั้นจริง • เกณฑ์ตอบเอง 95% จากอย่างน้อย 30 ข้อ)'),
      ...p.topics.map(t=>{const n=t.yes+t.no,ok=n>=30&&t.yes/n>=0.95;
        return h('div',{class:'bottopic'},h('span',null,botTopic(t.topic)),h('div',{class:'qbar'},h('div',{style:'width:'+(n?Math.round(t.yes/n*100):0)+'%'+(ok?';background:var(--ok)':'')})),
          h('small',null,pct(t.yes,n)+' ('+t.yes+'/'+n+')'+(n<30?' • ยังต้องการอีก '+(30-n)+' ข้อ':'')))})):null;
    top.replaceChildren(...[h('div',{class:'meta'},'ระบบคัดคำตอบแรกที่แอดมินตอบลูกค้าหลังบอทเสนอคำตอบ ต้องตอบตรงคำถาม ใช้กับลูกค้าคนอื่นได้ และไม่มีข้อมูลส่วนตัว แล้วให้บอทใช้เป็นแนวทาง (ไม่ใช้ราคาจากคำตอบ ราคามาจากตารางราคาเสมอ)'),
      sum,topics,
      p&&!p.enabled?h('div',{class:'meta warn'},'ⓘ ยังไม่ได้เปิดให้บอทใช้คลังนี้ เจ้าของร้านเปิดได้ที่ แชทบอท › ความฉลาดของบอท › "เรียนรู้จากคำตอบของแอดมินที่ผ่านเกณฑ์"'):null,
      owner?h('button',{type:'button',class:'sumbtn small',disabled:st.judging||!p||p.waiting===0,onclick:judge},st.judging?'กำลังคัด…':'คัดคำตอบที่รออยู่ตอนนี้'):null,
      st.note?h('div',{class:'meta'},st.note):null,st.error?h('div',{class:'note err'},st.error):null].filter(Boolean));
    const rows=p?p.rows:[];
    list.replaceChildren(...(rows.length?rows.map(r=>{const open=st.open.has(r.id);
      return h('div',{class:'ocard'+(r.blocked?' dimmed':'')},
        h('div',{class:'bothead2'},...[h('b',null,r.customer),r.topic?tag(botTopic(r.topic),r.topic==='product'?'var(--ok)':'#1565c0'):null,r.blocked?tag('เอาออกแล้ว','var(--danger)'):null,
          h('small',{class:'meta'},thaiTime(r.learned_at))].filter(Boolean)),
        h('div',{class:'botfade'},botBubble('ลูกค้าถาม',r.question,false),botBubble('บอทจะตอบแนวนี้',r.answer,true)),
        h('button',{type:'button',class:'linkbtn',onclick:()=>{open?st.open.delete(r.id):st.open.add(r.id);draw()}},(open?'▾':'▸')+' ข้อความจริงในแชท'),
        open?h('div',{class:'botdetail'},botBubble('ข้อความจริงของลูกค้า',r.original_question,false),botBubble('แอดมินตอบจริง',r.admin_reply,false)):null,
        h('div',{class:'botacts'},h('button',{type:'button',class:'sumbtn small',disabled:st.busy,onclick:()=>block(r)},r.blocked?'ใช้อีกครั้ง':'เอาออก'),
          h('button',{type:'button',class:'linkbtn',onclick:()=>{close();closeParent&&closeParent();goWatchChat(r.conversation_id)}},'เปิดแชท ›')))})
      :[st.busy&&!p?h('div',{class:'spin'}):h('div',{class:'empty small'},'ยังไม่มีคำตอบที่ผ่านเกณฑ์')]));
  }
  async function load(){st.busy=true;st.error='';draw();
    try{st.page=await apiGet('/v1/bot/learned')}catch(e){st.error=e.message||'โหลดไม่สำเร็จ กรุณาลองใหม่'}
    st.busy=false;draw()}
  async function block(r){st.busy=true;st.error='';draw();
    try{await api('/v1/bot/learn-block',{id:r.id,blocked:!r.blocked})}catch(e){st.error=e.message||'บันทึกไม่สำเร็จ กรุณาลองใหม่'}
    await load()}
  // The owner judges waiting admin replies now (up to 20 AI calls), so this one waits longer than other requests.
  async function judge(){
    st.judging=true;st.error='';st.note='';draw();
    try{
      const before=st.page?st.page.learned:0;
      const p=await authed(async()=>{
        const r=await timedFetch(API+'/v1/bot/learn',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+S.session.token},body:'{}',cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'},150000);
        let d=null;try{d=JSON.parse(r.text)}catch(e){}
        if(!r.ok)throw new ApiError(r.status,r.status===0?'AI ใช้เวลานานเกินไป ลองอีกครั้ง':(d&&(d.message||d.error))||('ผิดพลาด ('+r.status+')'));
        return d});
      st.note='คัดแล้ว ได้คำตอบใหม่ '+Math.max(p.learned-before,0)+' ข้อ'+(p.waiting>0?' • ยังรอ '+p.waiting+' ข้อ':'');
    }catch(e){st.error=e.message||'คัดไม่สำเร็จ กรุณาลองใหม่'}
    st.judging=false;await load();
  }
  load();
}

// ---- ภาพรวมร้าน (owner only, inbox_orders_dashboard): the Mac OrdersDashboardView on the phone. A period is when the
// customer uses the order (needed_by_date); cancelled orders are left out. Same numbers as the Mac and the Orders web.
const DASH_PERIODS={day:{tab:'วัน',title:'รายวัน',span:'14 วันล่าสุด',prev:'เมื่อวาน',now:'วันนี้'},
  week:{tab:'สัปดาห์',title:'รายสัปดาห์',span:'8 สัปดาห์ล่าสุด',prev:'สัปดาห์ก่อน',now:'สัปดาห์นี้'},
  month:{tab:'เดือน',title:'รายเดือน',span:'6 เดือนล่าสุด',prev:'เดือนก่อน',now:''}};
const ISO_TH_M=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'],ISO_TH_D=['อา','จ','อ','พ','พฤ','ศ','ส'];
const isoNum=s=>Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10))/864e5;
const isoStr=n=>new Date(n*864e5).toISOString().slice(0,10);
const isoAdd=(s,d)=>isoStr(isoNum(s)+d);
const isoWeekday=s=>new Date(isoNum(s)*864e5).getUTCDay();
const isoMonday=s=>isoAdd(s,-((isoWeekday(s)+6)%7));
const isoShort=(s,wd)=>(wd?ISO_TH_D[isoWeekday(s)]+' ':'')+(+s.slice(8,10))+' '+ISO_TH_M[+s.slice(5,7)-1];
const isoMonth=s=>ISO_TH_M[+s.slice(5,7)-1]+' '+String(+s.slice(0,4)+543).slice(-2);
const shopMoney=v=>{const s=Math.round(v*100);return s%100===0?(s/100).toLocaleString('en-US'):(s/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})};
function dashData(data,period){
  const today=String(data.today).slice(0,10),out={};
  const ranges=[];
  if(period==='day')for(let b=13;b>=0;b--){const d=isoAdd(today,-b);ranges.push([d,d,isoShort(d),isoShort(d,true)])}
  else if(period==='week'){const mon=isoMonday(today);for(let b=7;b>=0;b--){const s=isoAdd(mon,-7*b),e=isoAdd(s,6);ranges.push([s,e,isoShort(s),isoShort(s)+' – '+isoShort(e)])}}
  else{const y=+today.slice(0,4),m=+today.slice(5,7)-1;for(let b=5;b>=0;b--){const i=y*12+m-b,k=String(Math.floor(i/12)).padStart(4,'0')+'-'+String(i%12+1).padStart(2,'0');ranges.push([k+'-01',k+'-31',isoMonth(k),isoMonth(k)])}}
  const rows=data.orders.filter(o=>o.status!=='cancelled');out.cancelled=data.orders.length-rows.length;
  const within=(o,s,e)=>{const d=String(o.needed_by_date).slice(0,10);return d>=s&&d<=e};
  out.bars=ranges.map(([s,e,label,detail])=>{const inn=rows.filter(o=>within(o,s,e));return {label,detail,revenue:inn.reduce((a,o)=>a+o.total,0),orders:inn.length,rows:inn}});
  out.name=period==='month'?ISO_TH_M[+today.slice(5,7)-1]:DASH_PERIODS[period].now;
  const cur=out.bars[out.bars.length-1];
  out.prev=out.bars.length>1?out.bars[out.bars.length-2].revenue:0;
  out.revenue=cur.revenue;out.orders=cur.orders;out.pieces=cur.rows.reduce((a,o)=>a+o.items.reduce((x,i)=>x+i.quantity,0),0);
  out.average=out.orders?Math.round(out.revenue/out.orders):0;
  out.collected=rows.filter(o=>o.payment_status==='paid').reduce((a,o)=>a+o.total,0);
  out.outstanding=rows.filter(o=>o.payment_status!=='paid'&&o.status!=='done').reduce((a,o)=>a+o.total-(o.deposit_amount||0),0);
  const disc=rows.filter(o=>(o.discount_amount||0)>0);
  out.discount=disc.reduce((a,o)=>a+o.discount_amount,0);out.discountOrders=disc.length;
  const rm={};disc.forEach(o=>{const k=(o.discount_reason||'').trim()||'ไม่ระบุเหตุผล';rm[k]=rm[k]||[0,0];rm[k][0]++;rm[k][1]+=o.discount_amount});
  out.reasons=Object.entries(rm).map(([reason,[count,amount]])=>({reason,count,amount})).sort((a,b)=>b.amount-a.amount);
  const open=['inquiry','confirmed','designing','design_approved','in_production','ready_to_ship'];
  out.late=rows.filter(o=>open.includes(o.status)&&o.ship_by_planned&&o.ship_by_planned<today).length;
  out.active=rows.filter(o=>open.includes(o.status)).length;
  const pm={},cm={};
  rows.forEach(o=>{o.items.forEach(i=>{pm[i.product_name]=pm[i.product_name]||[0,0];pm[i.product_name][0]+=i.quantity;pm[i.product_name][1]+=i.line_total});
    cm[o.source_channel]=cm[o.source_channel]||[0,0];cm[o.source_channel][0]++;cm[o.source_channel][1]+=o.total});
  out.products=Object.entries(pm).map(([name,[qty,amount]])=>({name,qty,amount})).sort((a,b)=>b.amount-a.amount);
  out.channels=Object.entries(cm).map(([channel,[orders,amount]])=>({channel,orders,amount})).sort((a,b)=>b.amount-a.amount);
  return out;
}
const DASH_CH_COLOR={line:'#4f9a63',tiktok:'#a8443a',ig:'#3f7fb8'};
function openOverview(){
  S.ph='overview';
  const st={rows:null,error:'',loading:false,period:localStorage.getItem('standbyy.dashPeriod')||'month',pick:null};
  if(!DASH_PERIODS[st.period])st.period='month';
  const box=h('div',{class:'ordersbody full dash'});
  const reload=h('button',{type:'button','aria-label':'โหลดใหม่',onclick:()=>load()},'↻');
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'ภาพรวมร้าน'),reload),menuTabs('more'),box);
  pullRefresh(box,()=>load());
  const mine=()=>S.ph==='overview';
  const card=(title,sub,...kids)=>h('div',{class:'ocard'},h('b',null,title),sub?h('small',{class:'meta'},sub):null,...kids.filter(Boolean));
  const tile=(label,value,unit,hint,tone)=>h('div',{class:'dtile'},h('small',null,label),h('div',{class:'dval'},h('b',{style:tone?'color:'+tone:''},value),h('span',null,unit)),h('small',null,hint));
  function draw(){
    if(!mine())return;
    if(!st.rows){box.replaceChildren(...(st.error?[h('div',{class:'note err'},st.error)]:skel(4)));return}
    const P=DASH_PERIODS[st.period],d=dashData(st.rows,st.period);
    const diff=d.prev>0?Math.round((d.revenue-d.prev)/d.prev*100):null;
    const seg=h('div',{class:'tabs'},...Object.entries(DASH_PERIODS).map(([k,p])=>h('button',{type:'button',class:st.period===k?'on':'',onclick:()=>{st.period=k;st.pick=null;localStorage.setItem('standbyy.dashPeriod',k);draw()}},p.tab)));
    const tiles=h('div',{class:'dtiles'},
      tile('ยอดขาย '+d.name,shopMoney(d.revenue),'฿',diff==null?'ยังไม่มีข้อมูล'+P.prev+'เทียบ':(diff>=0?'▲ ':'▼ ')+Math.abs(diff)+'% เทียบ'+P.prev+' ('+shopMoney(d.prev)+' ฿)',null),
      tile('ออเดอร์ '+d.name,String(d.orders),'ใบ',d.pieces+' ชิ้น · เฉลี่ย '+shopMoney(d.average)+' ฿/ใบ'),
      tile('งานที่ยังไม่ปิด',String(d.active),'ใบ',d.late>0?'เลยกำหนดส่งแล้ว '+d.late+' ใบ':'ไม่มีงานเลยกำหนด',d.late>0?'var(--danger)':null),
      tile('ยอดค้างชำระ',shopMoney(d.outstanding),'฿','เก็บครบแล้ว '+shopMoney(d.collected)+' ฿',d.outstanding>0?'var(--warn)':'var(--ok)'));
    if(diff!=null)tiles.firstChild.lastChild.style.color=diff>=0?'var(--ok)':'var(--danger)';
    if(d.late>0)tiles.children[2].lastChild.style.color='var(--danger)';
    // Sales bars: the newest bar shows its amount; tap another bar to see its days, amount and orders.
    const max=Math.max(1,...d.bars.map(b=>b.revenue)),pick=st.pick==null?d.bars.length-1:st.pick,pb=d.bars[pick];
    const chart=d.bars.every(b=>!b.revenue)?h('div',{class:'empty small'},'ยังไม่มีข้อมูลยอดขาย'):h('div',null,
      h('div',{class:'dchart'+(st.period==='day'?' dense':'')},...d.bars.map((b,i)=>h('button',{type:'button',class:'dbar'+(i===d.bars.length-1?' last':'')+(i===pick?' on':''),'aria-label':b.detail+' '+shopMoney(b.revenue)+' บาท '+b.orders+' ใบ',onclick:()=>{st.pick=i;draw()}},
        h('i',{style:'height:'+(b.revenue>0?Math.max(2,b.revenue/max*100):0)+'%'}),h('small',null,b.label)))),
      h('div',{class:'dpick'},h('span',null,pb.detail),h('b',null,shopMoney(pb.revenue)+' ฿'),h('small',null,pb.orders+' ใบ')));
    const ptop=Math.max(1,d.products[0]?d.products[0].amount:1);
    const products=d.products.length?d.products.slice(0,6).map(p=>h('div',{class:'drow'},h('div',{class:'dline'},h('span',null,p.name),h('small',null,p.qty+' ชิ้น'),h('b',null,shopMoney(p.amount))),
      h('div',{class:'qbar thin'},h('div',{style:'width:'+(p.amount/ptop*100)+'%'})))):[h('div',{class:'meta'},'ยังไม่มีข้อมูล')];
    const ctot=Math.max(1,d.channels.reduce((a,c)=>a+c.amount,0));
    const chColor=c=>DASH_CH_COLOR[c]||'#4a5b6b';
    const channels=d.channels.length?[h('div',{class:'dstack'},...d.channels.map(c=>h('i',{style:'flex:'+c.amount+';background:'+chColor(c.channel)}))),
      ...d.channels.map(c=>h('div',{class:'dline'},h('em',{style:'background:'+chColor(c.channel)}),h('span',null,CHANNEL[c.channel]||c.channel),h('small',null,c.orders+' ใบ'),h('b',null,shopMoney(c.amount)),h('small',{class:'pct'},Math.round(c.amount/ctot*100)+'%')))]
      :[h('div',{class:'meta'},'ยังไม่มีข้อมูล')];
    const discounts=[h('div',{class:'dstats'},h('div',null,h('small',null,'ส่วนลดรวม'),h('b',{style:'color:var(--accent)'},shopMoney(d.discount)+' ฿')),
        h('div',null,h('small',null,'ออเดอร์ที่มีส่วนลด'),h('b',null,d.discountOrders+' ใบ')),
        h('div',null,h('small',null,'เฉลี่ยต่อใบที่ลด'),h('b',null,shopMoney(d.discountOrders?Math.round(d.discount/d.discountOrders):0)+' ฿'))),
      ...d.reasons.slice(0,5).map(r=>h('div',{class:'dline'},h('span',null,r.reason),h('small',null,r.count+' ครั้ง'),h('b',{style:'color:var(--accent)'},'−'+shopMoney(r.amount)))),
      d.discount===0?h('div',{class:'meta'},'ยังไม่มีการให้ส่วนลดในช่วงนี้'):null];
    box.replaceChildren(...[h('div',{class:'meta'},'นับจากวันที่ลูกค้าใช้งาน · ไม่รวมออเดอร์ที่ยกเลิก ('+d.cancelled+' ใบ)'),seg,
      st.error?h('div',{class:'note err'},st.error):null,tiles,
      card('ยอดขาย'+P.title,P.span,chart),card('สินค้าขายดี','เรียงตามยอดเงิน',...products),
      card('ออเดอร์มาจากช่องทางไหน',null,...channels),card('ส่วนลดที่ให้ไป','ดูว่าลดเพราะอะไรบ่อยสุด',...discounts)].filter(Boolean));
  }
  async function load(){
    if(st.loading)return;st.loading=true;reload.disabled=true;
    try{const r=await rpc('inbox_orders_dashboard',{});if(!mine())return;st.rows=r;st.error=''}
    catch(e){st.error=e.message}
    finally{st.loading=false;reload.disabled=false;draw()}
  }
  draw();load();
}

// ---- ลูกค้า (inbox_customers, migration 060): the Mac CustomersView on the phone. The list with groups and sorting,
// a customer's stats and order history, edit (inbox_update_customer), and for the owner: PDPA forget and merging
// customers that are probably the same person (inbox_customer_duplicates / inbox_merge_customers).
const CUSTOMER_QUIET_DAYS=90;
const custQuiet=r=>r.orders>0&&r.open_orders===0&&(r.days_since||0)>CUSTOMER_QUIET_DAYS;
const custSub=r=>[r.real_name,(CHANNEL[r.channel]||r.channel)+(r.channel_handle?' · @'+r.channel_handle:''),r.phone].filter(Boolean).join(' · ');
const isoShortOr=s=>s&&s.length>=10?isoShort(s.slice(0,10)):'—';
function openCustomers(){
  S.ph='customers';
  const saved=JSON.parse(localStorage.getItem('standbyy.custView')||'{}');
  const st={data:null,error:'',loading:false,q:'',channel:saved.channel||'all',group:saved.group||'all',sort:saved.sort||'last',desc:saved.desc!==false};
  const keep=()=>localStorage.setItem('standbyy.custView',JSON.stringify({channel:st.channel,group:st.group,sort:st.sort,desc:st.desc}));
  const box=h('div',{class:'ordersbody full cust'});
  const reload=h('button',{type:'button','aria-label':'โหลดใหม่',onclick:()=>load()},'↻');
  const dupBtn=h('button',{type:'button',class:'barbtn',style:'display:none',onclick:()=>openCustomerDuplicates(load)},'ลูกค้าซ้ำ');
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'ลูกค้า'),dupBtn,reload),menuTabs('more'),box);
  pullRefresh(box,()=>load());
  const mine=()=>S.ph==='customers';
  const search=h('input',{type:'search',placeholder:'ค้นชื่อ · ชื่อจริง · @handle · เบอร์โทร',oninput:()=>{st.q=search.value;drawList()}});
  const chSel=h('select',{'aria-label':'ช่องทาง',onchange:()=>{st.channel=chSel.value;keep();drawList()}},...[['all','ทุกช่องทาง'],['line','LINE'],['tiktok','TikTok'],['ig','IG']].map(([v,l])=>h('option',{value:v,selected:st.channel===v},l)));
  const sortSel=h('select',{'aria-label':'เรียงตาม',onchange:()=>{st.sort=sortSel.value;keep();drawList()}},...[['last','สั่งล่าสุด'],['name','ชื่อ'],['orders','จำนวนออเดอร์'],['spend','ยอดรวม']].map(([v,l])=>h('option',{value:v,selected:st.sort===v},l)));
  const dirBtn=h('button',{type:'button',class:'fchip','aria-label':'สลับลำดับ',onclick:()=>{st.desc=!st.desc;keep();drawList()}});
  const groups=h('div',{class:'tabs scroll'});
  const summary=h('div',{class:'dtiles'}),list=h('div',{class:'custlist'}),foot=h('div',{class:'meta',style:'text-align:center;display:block'});
  const controls=h('div',{class:'custctl'},search,h('div',{class:'custrow'},chSel,sortSel,dirBtn));
  function rows(){
    const term=st.q.trim(),digits=term.replace(/\D/g,''),norm=s=>(s||'').toLowerCase().replace(/^@/,''),t=norm(term);
    const out=(st.data?st.data.customers:[]).filter(r=>{
      if(!!r.placeholder!==(st.group==='chat'))return false;
      if(st.channel!=='all'&&r.channel!==st.channel)return false;
      if(st.group==='repeat'&&r.orders<2)return false;
      if(st.group==='quiet'&&!custQuiet(r))return false;
      if(st.group==='none'&&r.orders!==0)return false;
      if(!term)return true;
      if(digits.length>=4&&(r.phone||'').replace(/\D/g,'').includes(digits))return true;
      return norm(r.display_name).includes(t)||norm(r.real_name).includes(t)||norm(r.channel_handle).includes(t)});
    const by={name:(a,b)=>a.display_name.localeCompare(b.display_name,'th',{numeric:true}),orders:(a,b)=>a.orders-b.orders,spend:(a,b)=>a.spend-b.spend,
      last:(a,b)=>(a.last_order||'')<(b.last_order||'')?-1:(a.last_order||'')>(b.last_order||'')?1:0}[st.sort]||(()=>0);
    return out.sort((a,b)=>{const c=by(a,b);if(c===0)return a.display_name.localeCompare(b.display_name,'th',{numeric:true});return st.desc?-c:c});
  }
  function drawSummary(){
    const all=st.data.customers.filter(r=>!r.placeholder),buyers=all.filter(r=>r.orders>0),rep=buyers.filter(r=>r.orders>=2).length,quiet=buyers.filter(custQuiet).length;
    const rate=buyers.length?Math.round(rep/buyers.length*100):0;
    const tile=(l,v,hint,tone)=>h('div',{class:'dtile'},h('small',null,l),h('div',{class:'dval'},h('b',{style:tone?'color:'+tone:''},v)),h('small',null,hint));
    summary.replaceChildren(tile('ลูกค้าทั้งหมด',String(all.length),'เคยสั่งจริง '+buyers.length+' คน'),
      tile('สั่งซ้ำ',rate+'%',rep+' จาก '+buyers.length+' คนที่เคยสั่ง','var(--ok)'),
      tile('เงียบไป',String(quiet),'หายเกิน '+CUSTOMER_QUIET_DAYS+' วัน ไว้ทักกลับ',quiet>0?'var(--warn)':null),
      tile('ยอดขายรวม',shopMoney(buyers.reduce((a,r)=>a+r.spend,0))+' ฿','ไม่รวมงานที่ยกเลิก'));
  }
  function drawList(){
    if(!mine())return;
    dirBtn.textContent=st.desc?'↓ มากไปน้อย':'↑ น้อยไปมาก';
    const ph=st.data.customers.filter(r=>r.placeholder).length;
    groups.replaceChildren(...[['all','ทั้งหมด'],['repeat','สั่งซ้ำ'],['quiet','เงียบไป'],['none','ยังไม่เคยสั่ง'],['chat','ทักมาเฉย ๆ'+(ph?' ('+ph+')':'')]].map(([k,l])=>h('button',{type:'button',class:st.group===k?'on':'',onclick:()=>{st.group=k;keep();drawList()}},l)));
    const rs=rows();
    list.replaceChildren(...(rs.length?rs.map(r=>h('button',{type:'button',class:'row custrowitem',onclick:()=>openCustomer(r.id,load)},
      h('div',{class:'cmain'},h('b',null,r.display_name),h('small',null,custSub(r)||'—')),
      h('div',{class:'cside'},h('b',null,shopMoney(r.spend)),
        h('small',null,r.orders+' ออเดอร์',r.open_orders>0?h('em',null,' ('+r.open_orders+' ค้าง)'):null),
        h('small',null,r.last_order?'ล่าสุด '+isoShortOr(r.last_order):'ยังไม่เคยสั่ง',custQuiet(r)&&r.days_since!=null?h('span',{class:'wtag',style:'--c:var(--warn)'},r.days_since+' วัน'):null)))):
      [h('div',{class:'empty small'},'ไม่พบลูกค้า ลองเปลี่ยนคำค้นหรือกลุ่มที่เลือก')]));
    foot.textContent='แสดง '+rs.length+' จาก '+st.data.customers.filter(r=>!!r.placeholder===(st.group==='chat')).length+' รายการ'+(st.group==='chat'?' · คนที่ทักแชทแต่ยังไม่เคยสั่ง ระบบสร้างข้อมูลให้เอง':'');
  }
  function draw(){
    if(!mine())return;
    if(!st.data){box.replaceChildren(...(st.error?[h('div',{class:'note err'},st.error)]:skel(6)));return}
    dupBtn.style.display=st.data.role==='owner'?'':'none';
    drawSummary();drawList();
    if(!box.contains(list))box.replaceChildren(summary,controls,groups,list,foot);
    if(st.error&&!box.querySelector('.note.err'))box.prepend(h('div',{class:'note err'},st.error));
  }
  async function load(){
    if(st.loading)return;st.loading=true;reload.disabled=true;
    try{const d=await rpc('inbox_customers',{p_all:true});if(!mine())return;st.data=d;st.error='';const e=box.querySelector('.note.err');if(e)e.remove()}
    catch(e){st.error=e.message}
    finally{st.loading=false;reload.disabled=false;draw()}
  }
  draw();load();
}
// One customer: stats, order history, edit, open chat; owner: forget (PDPA).
function openCustomer(id,changed){
  const layer=h('div',{class:'overlay viewer filelayer'}),close=()=>layer.remove();
  const title=h('b',null,'ลูกค้า'),body=h('div',{class:'ordersbody full aibody'},h('div',{class:'empty'},'กำลังโหลด…'));
  layer.append(h('div',{class:'pickhead'},title,closeBtn(close,true)),body);document.body.append(layer);
  let data=null;
  const tile=(l,v,hint)=>h('div',{class:'dtile'},h('small',null,l),h('div',{class:'dval'},h('b',{style:'font-size:17px'},v)),h('small',null,hint));
  function draw(){
    const s=data.stat;title.textContent=s.display_name;
    const badges=[s.orders>=2?h('span',{class:'wtag',style:'--c:var(--ok)'},'ลูกค้าสั่งซ้ำ'):null,s.open_orders>0?h('span',{class:'wtag',style:'--c:var(--accent)'},'มีงานค้าง '+s.open_orders):null,
      custQuiet(s)&&s.days_since!=null?h('span',{class:'wtag',style:'--c:var(--warn)'},'เงียบไป '+s.days_since+' วัน'):null].filter(Boolean);
    const copy=async()=>{const lines=[s.real_name||s.display_name,s.phone,s.default_address].filter(x=>x&&x.trim());
      if(!lines.length){toast('ยังไม่มีข้อมูลให้ก็อป');return}
      try{await navigator.clipboard.writeText(lines.join('\n'));toast('ก็อปข้อมูลลูกค้าแล้ว')}catch(e){toast('ก็อปไม่สำเร็จ')}};
    const chat=()=>{if(data.conversation_id&&conv(data.conversation_id)){close();goWatchChat(data.conversation_id)}else toast('ยังไม่พบแชทของลูกค้าคนนี้ในแอป')};
    const orders=data.orders.length?data.orders.map(o=>h('button',{type:'button',class:'row custorder',onclick:()=>{close();goSection('orders');openOrderDetail(o.id)}},
      h('div',{class:'cmain'},h('b',null,o.order_no),h('small',null,o.products||'—')),
      h('div',{class:'cside'},h('b',null,shopMoney(o.total)),h('span',{class:'wtag',style:'--c:'+(o.status==='cancelled'?'var(--danger)':o.status==='done'?'var(--ok)':'var(--muted)')},STATUS[o.status]||o.status),h('small',null,isoShortOr(o.needed_by_date))))):[h('div',{class:'meta'},'ยังไม่มีออเดอร์')];
    body.replaceChildren(...[
      h('div',{class:'ocard'},h('div',{class:'meta',style:'display:block'},custSub(s)||'—'),badges.length?h('div',{class:'bottags',style:'padding:0'},...badges):null,
        h('div',{class:'botbtns'},h('button',{type:'button',class:'sumbtn small go',onclick:chat},'💬 เปิดแชท'),h('button',{type:'button',class:'sumbtn small',onclick:copy},'ก็อปข้อมูล'),
          h('button',{type:'button',class:'sumbtn small',onclick:()=>editCustomer(s,fresh=>{data=fresh;draw();changed&&changed()})},'แก้ไข'))),
      h('div',{class:'dtiles'},tile('ออเดอร์ทั้งหมด',String(s.orders),'ไม่รวมงานที่ยกเลิก'),
        tile('ยอดรวม',shopMoney(s.spend)+' ฿','เฉลี่ย '+shopMoney(s.orders?Math.round(s.spend/s.orders):0)+' ฿/ออเดอร์'),
        tile('สั่งครั้งแรก',isoShortOr(s.first_order),'อยู่ในระบบตั้งแต่ '+isoShortOr(s.created_date)),
        tile('สั่งล่าสุด',isoShortOr(s.last_order),s.days_since!=null?s.days_since+' วันก่อน':'ยังไม่เคยสั่ง')),
      s.default_address?h('div',{class:'ocard'},h('b',null,'ที่อยู่ตั้งต้น'),h('div',{class:'bbub',style:'background:none;padding:0'},s.default_address)):null,
      h('div',{class:'ocard'},h('b',null,'ประวัติออเดอร์'),h('small',{class:'meta'},data.orders.length+' รายการ'),...orders),
      data.role==='owner'?h('div',{class:'ocard'},h('b',null,'ข้อมูลส่วนบุคคล (PDPA)'),
        h('div',{class:'meta',style:'display:block'},data.orders.length?'ถ้าลูกค้าขอให้ลบข้อมูล: ระบบจะลบชื่อ–เบอร์–ที่อยู่–ลิงก์แชท และล้างที่อยู่จัดส่งใน '+data.orders.length+' ออเดอร์ แต่ยังเก็บยอดขายไว้':'ถ้าลูกค้าขอให้ลบข้อมูล: ลูกค้าคนนี้ไม่มีออเดอร์ ระบบจะลบทิ้งทั้งรายชื่อ'),
        h('button',{type:'button',class:'linkbtn danger',onclick:()=>forgetCustomer(s,data.orders.length,deleted=>{changed&&changed();if(deleted)close();else load()})},'ลบข้อมูลส่วนตัว')):null].filter(Boolean));
  }
  async function load(){
    try{const d=await rpc('inbox_customer',{p_customer:id});
      if(!d.stat||d.stat.id!==id){close();toast('ไม่พบลูกค้าคนนี้แล้ว');changed&&changed();return}
      data=d;draw()}
    catch(e){if(!data)body.replaceChildren(h('div',{class:'note err'},e.message),h('button',{type:'button',class:'linkbtn',onclick:load},'ลองใหม่'));else toast(e.message)}
  }
  load();
}
function editCustomer(s,saved){
  const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>ov.remove();
  const inp=(v,ph,type)=>{const i=h('input',{type:type||'text',placeholder:ph});i.value=v||'';return i};
  const name=inp(s.display_name,'เช่น พี่แนน / ร้านหมูกระทะ'),real=inp(s.real_name,'ชื่อ นามสกุล'),phone=inp(s.phone,'08x-xxx-xxxx','tel'),
    handle=inp(s.channel_handle,'ชื่อบัญชี'),link=inp(s.channel_link,'https://chat.line.biz/…','url'),addr=h('textarea',{rows:3,placeholder:'ที่อยู่จัดส่ง'});addr.value=s.default_address||'';
  let ch=s.channel;
  const chs=h('div',{class:'tabs'});const drawCh=()=>chs.replaceChildren(...[['line','LINE'],['tiktok','TikTok'],['ig','IG']].map(([v,l])=>h('button',{type:'button',class:ch===v?'on':'',onclick:()=>{ch=v;drawCh()}},l)));drawCh();
  const err=h('div');
  const fld=(l,c)=>h('label',{class:'fld'},h('span',null,l),c);
  const ok=h('button',{type:'button',class:'primary',onclick:save},'บันทึก');
  const upd=()=>{ok.disabled=!name.value.trim()};name.addEventListener('input',upd);upd();
  async function save(){
    ok.disabled=true;ok.textContent='กำลังบันทึก…';err.replaceChildren();
    try{const fresh=await rpc('inbox_update_customer',{p_customer:s.id,p_name:name.value,p_real_name:real.value,p_phone:phone.value,p_channel:ch,p_handle:handle.value,p_link:link.value,p_address:addr.value});
      done();toast('บันทึกข้อมูลลูกค้าแล้ว');saved(fresh)}
    catch(e){err.replaceChildren(h('div',{class:'note err'},e.message));ok.textContent='บันทึก';upd()}
  }
  ov.append(h('div',{class:'sheet tall'},sheetHead('แก้ไขข้อมูลลูกค้า',done),h('div',{class:'note'},'แก้ที่นี่มีผลกับทุกออเดอร์ของลูกค้าคนนี้'),
    fld('ชื่อที่ใช้เรียก (ในระบบ) *',name),fld('ชื่อ–นามสกุลจริง (ใช้ตอนออกใบเสร็จ/จัดส่ง)',real),fld('เบอร์โทร',phone),fld('ช่องทาง',chs),
    fld('@handle',handle),fld('ลิงก์แชท',link),fld('ที่อยู่ตั้งต้น',addr),err,ok));
  ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);
}
function forgetCustomer(s,orderCount,done){
  const ov=h('div',{class:'overlay',style:'z-index:60'}),close=()=>ov.remove();
  const c=h('input',{type:'text',placeholder:'ลบ',autocomplete:'off'}),err=h('div');
  const ok=h('button',{type:'button',class:'primary danger',disabled:true,onclick:run},'ยืนยันลบ');
  c.addEventListener('input',()=>{ok.disabled=c.value.trim()!=='ลบ'});
  async function run(){
    ok.disabled=true;err.replaceChildren();
    try{const r=await rpc('inbox_forget_customer',{p_customer:s.id,p_confirm:c.value.trim()});close();
      toast(r.mode==='deleted'?'ลบลูกค้าออกจากระบบแล้ว':'ลบข้อมูลส่วนตัวแล้ว');done(r.mode==='deleted')}
    catch(e){err.replaceChildren(h('div',{class:'note err'},e.message));ok.disabled=c.value.trim()!=='ลบ'}
  }
  ov.append(h('div',{class:'sheet'},sheetHead('ลบข้อมูลส่วนตัวลูกค้า',close),
    h('div',{class:'note err'},h('b',null,'ย้อนกลับไม่ได้'),h('div',null,orderCount===0?'จะลบ “'+s.display_name+'” ออกจากระบบถาวร':'จะล้างชื่อ เบอร์ ที่อยู่ และลิงก์แชทของ “'+s.display_name+'” รวมถึงที่อยู่จัดส่งใน '+orderCount+' ออเดอร์ — ตัวเลขยอดขายยังอยู่')),
    h('label',{class:'fld'},h('span',null,'พิมพ์คำว่า ลบ เพื่อยืนยัน'),c),err,ok));
  ov.onclick=e=>{if(e.target===ov)close()};document.body.append(ov);c.focus();
}
// Owner: customers that are probably the same person (same phone, or same handle on one channel); keep the first.
function openCustomerDuplicates(changed){
  const layer=h('div',{class:'overlay viewer filelayer'}),close=()=>layer.remove();
  const body=h('div',{class:'ordersbody full aibody'});
  layer.append(h('div',{class:'pickhead'},h('b',null,'ลูกค้าซ้ำ'),closeBtn(close,true)),body);document.body.append(layer);
  let groups=null,error='',busy=false;
  function draw(){
    const intro=h('div',{class:'meta',style:'display:block'},'เบอร์ตรงกัน @handle ตรงกันในช่องทางเดียวกัน หรือเป็นแชทเดียวกัน — กด รวมเข้า เพื่อย้ายออเดอร์ทั้งหมดไปไว้ที่คนที่เก็บไว้');
    if(!groups){body.replaceChildren(intro,error?h('div',{class:'note err'},error):h('div',{class:'spin'}));return}
    body.replaceChildren(intro,...(error?[h('div',{class:'note err'},error)]:[]),...(groups.length?groups.map(g=>{const keep=g.customers[0];
      return h('div',{class:'ocard'},h('small',{class:'meta'},g.kind==='phone'?'เบอร์เดียวกัน':g.kind==='chat'?'แชทเดียวกัน':'@handle เดียวกัน'),...g.customers.map(c=>h('div',{class:'dupe'},
        h('div',{class:'cmain'},h('b',null,c.display_name),h('small',null,[CHANNEL[c.channel]||c.channel,c.phone,c.channel_handle?'@'+c.channel_handle:null].filter(Boolean).join(' · '))),
        h('div',{class:'cside'},h('small',null,c.order_count+' ออเดอร์'),c.id===keep.id?h('span',{class:'wtag',style:'--c:var(--ok)'},'เก็บไว้'):
          h('button',{type:'button',class:'sumbtn small',disabled:busy,onclick:()=>merge(c,keep)},'รวมเข้า '+keep.display_name)))))}):[h('div',{class:'empty small'},'ไม่พบลูกค้าซ้ำ')]));
  }
  async function load(){try{groups=await rpc('inbox_customer_duplicates',{});error=''}catch(e){error=e.message}draw()}
  async function merge(from,into){
    if(!confirm('รวมลูกค้า?\n\nย้ายออเดอร์ของ “'+from.display_name+'” ไปไว้ที่ “'+into.display_name+'” แล้วซ่อนรายชื่อเดิม — ย้อนกลับไม่ได้'))return;
    busy=true;draw();
    try{const r=await rpc('inbox_merge_customers',{p_from:from.id,p_into:into.id});toast('รวมลูกค้าแล้ว — ย้าย '+r.moved+' ออเดอร์');changed&&changed()}
    catch(e){toast(e.message)}
    busy=false;await load();
  }
  draw();load();
}

// ---- จัดการสินค้า (owner, migration 064): the Mac ProductManagerView on the phone. Products, sizes and quantity
// discounts: add, edit, show or hide, reorder, remove (a product or size used by orders is hidden instead).
const numIn=s=>{const v=String(s).replace(/,/g,'').trim();return v===''?null:Number(v)};
const plainNum=v=>v==null?'':String(Math.round(v*100)/100);
const ruleLabel=r=>r.type==='unit_price_tier'?r.min_qty+' ชิ้นขึ้นไป → '+shopMoney(r.unit_price||0)+' บาท/ชิ้น':r.min_qty+' ชิ้นขึ้นไป −'+plainNum(r.percent||0)+'%';
function openProductManager(onClose){
  const st={types:null,rates:null,error:'',busy:false};
  const layer=h('div',{class:'overlay viewer filelayer'}),close=()=>{layer.remove();onClose&&onClose()};
  const body=h('div',{class:'ordersbody full aibody'});
  layer.append(h('div',{class:'pickhead'},h('b',null,'จัดการสินค้า'),closeBtn(close,true)),body);document.body.append(layer);
  const rateText=t=>{const rs=st.rates;if(!rs||!rs.length)return null;const r=rs.find(x=>x.id===t.custom_size_rate_id)||rs[0];return 'ขนาดพิเศษ: '+r.name+' × '+r.rate};
  const tag=(t,c)=>h('span',{class:'wtag',style:'--c:'+c},t);
  const toggle=(on,label,fn)=>{const c=h('input',{type:'checkbox',checked:on,disabled:st.busy,'aria-label':label,onchange:()=>fn(c.checked)});return h('label',{class:'pmswitch'},c)};
  const arrows=(i,n,move)=>h('div',{class:'pmarrows'},h('button',{type:'button','aria-label':'เลื่อนขึ้น',disabled:st.busy||i===0,onclick:()=>move(-1)},'▲'),h('button',{type:'button','aria-label':'เลื่อนลง',disabled:st.busy||i===n-1,onclick:()=>move(1)},'▼'));
  const ic=(label,txt,fn,danger)=>h('button',{type:'button',class:'pmic'+(danger?' danger':''),'aria-label':label,disabled:st.busy,onclick:fn},txt);
  const extras=productExtrasCard(()=>load());
  function draw(){
    const head=h('div',{class:'pmhead'},h('div',{class:'meta',style:'display:block;flex:1'},'แก้ราคาที่นี่ไม่ย้อนไปแก้ออเดอร์เก่า • ลบของที่มีออเดอร์ใช้อยู่ จะเป็นการซ่อนแทน'),
      h('button',{type:'button',class:'sumbtn small go',disabled:st.busy,onclick:()=>editSheet('type',null,null)},'+ เพิ่มสินค้า'));
    if(!st.types){body.replaceChildren(head,st.error?h('div',{class:'note err'},st.error):h('div',{class:'spin'}));return}
    const ids=st.types.map(t=>t.id);
    body.replaceChildren(head,...(st.error?[h('div',{class:'note err'},st.error)]:[]),...st.types.map((t,ti)=>h('div',{class:'ocard pmcard'+(t.is_active?'':' off')},
      h('div',{class:'pmrow top'},arrows(ti,st.types.length,d=>reorder('type',ids,ti,d)),
        h('div',{class:'pmmain'},h('div',{class:'pmname'},h('b',null,t.name),t.is_active?null:tag('ซ่อนอยู่','var(--muted)'),t.design_included==null?tag('ยังไม่กำหนดค่าออกแบบ','var(--warn)'):null),
          h('small',null,[t.code,t.spec,t.design_included===true?'รวมค่าออกแบบ':t.design_included===false?'ไม่รวมค่าออกแบบ':null,rateText(t)].filter(Boolean).join(' • '))),
        toggle(t.is_active,'แสดงสินค้า '+t.name,v=>setActive('type',t.id,v)),ic('แก้ไขสินค้า','✎',()=>editSheet('type',t,t)),ic('ลบสินค้า','🗑',()=>remove('type',t),true)),
      h('small',{class:'pmsec'},'ขนาดและราคา'),
      ...t.sizes.map((z,zi)=>h('div',{class:'pmrow'+(z.is_active?'':' off')},arrows(zi,t.sizes.length,d=>reorder('size',t.sizes.map(x=>x.id),zi,d)),
        h('div',{class:'pmmain'},h('div',{class:'pmname'},h('span',null,z.label),z.is_active?null:tag('ซ่อน','var(--muted)')),
          h('small',null,[z.w_cm!=null&&z.h_cm!=null?plainNum(z.w_cm)+'×'+plainNum(z.h_cm)+' ซม.':null,z.used>0?'ใช้ใน '+z.used+' รายการ':null].filter(Boolean).join(' • '))),
        h('b',{class:'pmprice'},shopMoney(z.price)+' ฿'),toggle(z.is_active,'แสดงขนาด '+z.label,v=>setActive('size',z.id,v)),ic('แก้ไขขนาด','✎',()=>editSheet('size',t,z)),ic('ลบขนาด','🗑',()=>remove('size',z),true))),
      h('button',{type:'button',class:'linkbtn pmadd',disabled:st.busy,onclick:()=>editSheet('size',t,null)},'+ เพิ่มขนาด'),
      h('small',{class:'pmsec'},'ส่วนลดตามจำนวน (นับรวมทุกขนาดของสินค้านี้)'),
      ...(t.rules.length?t.rules.map(r=>h('div',{class:'pmrow'+(r.is_active?'':' off')},h('div',{class:'pmmain'},h('div',{class:'pmname'},h('span',null,ruleLabel(r)),r.is_active?null:tag('ปิดอยู่','var(--muted)'))),
        toggle(r.is_active,'ใช้ส่วนลด '+ruleLabel(r),v=>setActive('rule',r.id,v)),ic('แก้ไขส่วนลด','✎',()=>editSheet('rule',t,r)),ic('ลบส่วนลด','🗑',()=>remove('rule',r),true))):[h('small',{class:'meta'},'ยังไม่มีส่วนลด')]),
      h('button',{type:'button',class:'linkbtn pmadd',disabled:st.busy,onclick:()=>editSheet('rule',t,null)},'+ เพิ่มส่วนลด'))));
    if(!st.types.length)body.append(h('div',{class:'empty small'},'ยังไม่มีสินค้า กด + เพิ่มสินค้า'));
    body.append(extras);
  }
  async function load(){
    try{const [t,c]=await Promise.all([rpc('inbox_catalog_admin',{}),rpc('inbox_catalog',{}).catch(()=>null)]);st.types=t;if(c)st.rates=c.custom_size_rates||null;st.error=''}
    catch(e){st.error=e.message}
    draw();
  }
  async function run(fn){
    st.busy=true;draw();
    try{const msg=await fn();if(msg)toast(msg)}catch(e){toast(e.message)}
    st.busy=false;await load();
  }
  const setActive=(kind,id,active)=>run(()=>rpc('inbox_set_catalog_active',{p_kind:kind,p_id:id,p_active:active}).then(()=>null));
  const reorder=(kind,ids,i,d)=>{const a=ids.slice();[a[i],a[i+d]]=[a[i+d],a[i]];run(()=>rpc('inbox_reorder_catalog',{p_kind:kind,p_ids:a}).then(()=>null))};
  function remove(kind,x){
    const name=kind==='type'?'สินค้า “'+x.name+'”':kind==='size'?'ขนาด “'+x.label+'”':'ส่วนลด “'+ruleLabel(x)+'”';
    if(!confirm('ลบ'+name+'?\n\nถ้ามีออเดอร์ใช้อยู่ จะซ่อนแทนการลบ ประวัติราคาเดิมยังอยู่ครบ'))return;
    run(async()=>{
      if(kind==='rule'){await rpc('inbox_remove_discount_rule',{p_rule:x.id});return 'ลบขั้นส่วนลดแล้ว'}
      const r=kind==='type'?await rpc('inbox_remove_product_type',{p_type:x.id}):await rpc('inbox_remove_product_size',{p_size:x.id});
      const what=kind==='type'?'สินค้า':'ขนาด';
      return r.mode==='hard'?'ลบ'+what+'แล้ว':'ซ่อน'+what+'แล้ว — ลบจริงไม่ได้เพราะมี '+r.used+' ออเดอร์ที่ใช้อยู่ (ประวัติราคาเดิมยังอยู่ครบ)'});
  }
  // One form for a product, a size or a discount step, like the Mac CatalogEditSheet.
  function editSheet(kind,type,x){
    const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>ov.remove();
    const inp=(v,ph,mode)=>{const i=h('input',{type:'text',placeholder:ph||'',inputmode:mode||'text'});i.value=v==null?'':v;return i};
    const fld=(l,c)=>h('label',{class:'fld'},h('span',null,l),c);
    const seg=(opts,cur,onPick)=>{let v=cur;const box=h('div',{class:'tabs'});const d=()=>box.replaceChildren(...opts.map(([k,l])=>h('button',{type:'button',class:v===k?'on':'',onclick:()=>{v=k;d();onPick&&onPick(k)}},l)));d();box.val=()=>v;return box};
    const err=h('div'),ok=h('button',{type:'button',class:'primary'},'บันทึก');
    let title,fields,payload;
    if(kind==='type'){
      title=x?'แก้ไขสินค้า':'เพิ่มสินค้า';
      const name=inp(x&&x.name,'เช่น Standy'),code=inp(x&&x.code,'เช่น standy'),spec=inp(x&&x.spec,'เช่น PP board 3 มม. พร้อมขาตั้ง');
      const design=seg([['unset','ยังไม่กำหนด'],['yes','รวมค่าออกแบบ'],['no','ไม่รวม']],x?(x.design_included===true?'yes':x.design_included===false?'no':'unset'):'unset');
      const rs=st.rates||[];let rate=null;
      if(rs.length){rate=h('select',null,...rs.map((r,i)=>h('option',{value:i===0?'':r.id},r.name+' × '+r.rate+(i===0?' (ค่าเริ่มต้น)':''))));
        rate.value=x&&x.custom_size_rate_id&&rs.slice(1).some(r=>r.id===x.custom_size_rate_id)?x.custom_size_rate_id:''}
      fields=[fld('ชื่อสินค้า *',name),fld('รหัส (เว้นว่างให้สร้างจากชื่อ)',code),fld('สเปค',spec),fld('ค่าออกแบบ',design),rate?fld('ตัวคูณราคาขนาดพิเศษ',rate):null];
      payload=()=>{const p={name:name.value,code:code.value,spec:spec.value,design_included:design.val()==='yes'?true:design.val()==='no'?false:null};
        if(x)p.id=x.id;if(st.rates)p.custom_size_rate_id=rate?rate.value:'';return p};
    }else if(kind==='size'){
      title=(x?'แก้ไขขนาด':'เพิ่มขนาด')+' • '+type.name;
      const name=inp(x&&x.label,'เช่น 160 cm'),code=inp(x&&x.code,''),price=inp(x?plainNum(x.price):'','0','decimal'),w=inp(x?plainNum(x.w_cm):'','','decimal'),hh=inp(x?plainNum(x.h_cm):'','','decimal');
      fields=[fld('ชื่อขนาด *',name),fld('รหัส (เว้นว่างให้สร้างจากชื่อ)',code),fld('ราคาต่อชิ้น (บาท) *',price),h('div',{class:'pmpair'},fld('กว้าง (ซม.)',w),fld('สูง (ซม.)',hh))];
      payload=()=>{const p=numIn(price.value);if(p==null||!Number.isFinite(p))throw new Error('ราคาต้องเป็นตัวเลข');
        const o={product_type_id:type.id,label:name.value,code:code.value,price:p};if(x)o.id=x.id;
        for(const [k,el] of [['w_cm',w],['h_cm',hh]]){if(el.value.trim()){const v=numIn(el.value);if(!Number.isFinite(v))throw new Error('ขนาดต้องเป็นตัวเลข');o[k]=v}}
        return o};
    }else{
      title=(x?'แก้ไขส่วนลด':'เพิ่มส่วนลด')+' • '+type.name;
      const q=inp(x?String(x.min_qty):'','เช่น 5','numeric'),unit=inp(x?plainNum(x.unit_price):'','','decimal'),pct=inp(x?plainNum(x.percent):'','1–100','decimal');
      const fU=fld('ราคาต่อชิ้น (บาท) *',unit),fP=fld('ลด (%) *',pct);
      const show=k=>{fU.style.display=k==='unit_price_tier'?'':'none';fP.style.display=k==='percent'?'':'none'};
      const type_=seg([['unit_price_tier','ราคาต่อชิ้น'],['percent','ลดเปอร์เซ็นต์']],x?x.type:'unit_price_tier',show);show(type_.val());
      fields=[fld('ชนิด',type_),fld('ตั้งแต่กี่ชิ้น *',q),fU,fP];
      payload=()=>{const n=Number(q.value.trim());if(!q.value.trim()||!Number.isInteger(n))throw new Error('จำนวนขั้นต่ำต้องเป็นจำนวนเต็มตั้งแต่ 1');
        const o={product_type_id:type.id,type:type_.val(),min_qty:n};if(x)o.id=x.id;
        if(o.type==='unit_price_tier'){const u=numIn(unit.value);if(u==null||!Number.isFinite(u))throw new Error('ต้องใส่ราคาต่อชิ้นที่ไม่ติดลบ');o.unit_price=u}
        else{const p=numIn(pct.value);if(p==null||!Number.isFinite(p))throw new Error('ส่วนลดต้องอยู่ระหว่าง 1–100%');o.percent=p}
        return o};
    }
    ok.onclick=async()=>{
      err.replaceChildren();let p;try{p=payload()}catch(e){err.replaceChildren(h('div',{class:'note err'},e.message));return}
      const [fn,key]=kind==='type'?['inbox_save_product_type','p_type']:kind==='size'?['inbox_save_product_size','p_size']:['inbox_save_discount_rule','p_rule'];
      ok.disabled=true;ok.textContent='กำลังบันทึก…';
      try{await rpc(fn,{[key]:p});done();toast('บันทึกแล้ว');await load()}
      catch(e){err.replaceChildren(h('div',{class:'note err'},e.message));ok.disabled=false;ok.textContent='บันทึก'}
    };
    ov.append(h('div',{class:'sheet tall'},sheetHead(title,done),...fields.filter(Boolean),err,ok));
    ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);
  }
  draw();load();
}

// ---- ตั้งค่าส่วนอื่น (v64): my profile, password and idle timeout; the shop's settings; the shop's users (owner);
// the admins' discount limit and custom size multipliers (owner, in จัดการสินค้า). Same RPCs as the Mac app.
const SHIP_METHODS=[['pending','รอคอนเฟิร์ม'],['ems','EMS'],['grab_normal','Grab (ร้านเรียก)'],['grab_from_customer','Grab (ลูกค้าเรียก)'],['pickup','รับที่ร้าน']];
const shipName=m=>(SHIP_METHODS.find(x=>x[0]===m)||[m,m])[1];
const WEEK_TH=['อา','จ','อ','พ','พฤ','ศ','ส'];
const clone=x=>JSON.parse(JSON.stringify(x));
const intIn=(s,min,max)=>{const t=String(s).trim();if(!/^\d+$/.test(t))return null;const n=Number(t);return n>=min&&n<=max?n:null};
const numOk=(s,min,max)=>{const v=numIn(s);return v!=null&&Number.isFinite(v)&&v>=min&&v<=max?v:null};
const holidayText=s=>{const d=new Date(s+'T00:00:00');return isNaN(d)?s:d.toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit'})};
function sfld(label,ctl,hint){return h('label',{class:'fld'},h('span',null,label),ctl,hint?h('small',{class:'meta',style:'display:block'},hint):null)}
function tin(v,on,o){o=o||{};const i=h(o.area?'textarea':'input',{type:o.type||'text',inputmode:o.mode||'text',placeholder:o.ph||'',disabled:!!o.off,rows:o.rows,autocomplete:o.ac||'off'});
  i.value=v==null?'':v;i.oninput=()=>on(i.value);return i}
function sfLayer(title,onClose){
  const layer=h('div',{class:'overlay viewer filelayer'}),body=h('div',{class:'ordersbody full aibody'});
  const close=()=>{layer.remove();onClose&&onClose()};
  layer.append(h('div',{class:'pickhead'},h('b',null,title),closeBtn(close,true)),body);document.body.append(layer);
  return {layer,body,close};
}
// A card with its own draft and save row. Only the keys this card shows are saved, so two cards never overwrite each other.
// o: title, desc, load() → data, draft(data) → draft, canEdit(data), fields(d,ctx) → nodes, invalid(d) → text, save(d,data) → data, done
function draftCard(o){
  const st={data:null,saved:null,d:null,busy:false,err:''};
  const box=h('div',{class:'setbox'},h('div',{class:'spin'})),foot=h('div',{class:'setfoot'});
  const card=h('div',{class:'ocard setcard'},h('b',null,o.title),o.desc?h('div',{class:'meta',style:'display:block'},o.desc):null,box,foot);
  const dirty=()=>!!st.d&&JSON.stringify(st.d)!==JSON.stringify(st.saved);
  const editable=()=>!!st.data&&(o.canEdit?o.canEdit(st.data):true);
  const ctx={changed:()=>{st.err='';drawFoot()},redraw:()=>{st.err='';draw()},get data(){return st.data},get edit(){return editable()},card};
  function drawFoot(){
    const why=st.d&&o.invalid?o.invalid(st.d):'';
    if(!editable()||!dirty()){foot.replaceChildren(...(st.err?[h('div',{class:'note err'},st.err)]:[]));return}
    foot.replaceChildren(h('span',{class:'botbarmsg'+(st.err||why?' err':'')},st.err||why||'ยังไม่บันทึก'),
      h('button',{type:'button',class:'linkbtn',disabled:st.busy,onclick:()=>{st.d=clone(st.saved);st.err='';draw()}},'คืนค่า'),
      h('button',{type:'button',class:'primary small',disabled:st.busy||!!why,onclick:save},st.busy?'กำลังบันทึก…':(o.saveTitle||'บันทึก')));
  }
  function draw(){box.replaceChildren(...o.fields(st.d,ctx).filter(Boolean));drawFoot()}
  async function save(){
    st.busy=true;st.err='';drawFoot();
    try{const fresh=await o.save(st.d,st.data);card.setData(fresh,true);toast(o.done||'บันทึกแล้ว');o.after&&o.after(fresh)}
    catch(e){st.err=e.message}
    st.busy=false;drawFoot();
  }
  // New data from the server (after saving, or after another card changed it): keeps what is being typed unless reset.
  card.setData=(data,reset)=>{card.data=data;const keep=!reset&&dirty();st.data=data;st.saved=o.draft(data);if(!keep)st.d=clone(st.saved);draw()};
  card.reload=()=>o.load().then(d=>card.setData(d)).catch(e=>box.replaceChildren(h('div',{class:'note err'},e.message),h('button',{type:'button',class:'linkbtn',onclick:card.reload},'ลองใหม่')));
  card.reload();
  return card;
}
const onlyOwner=h('div',{class:'meta',style:'display:block'},'เฉพาะเจ้าของร้านแก้ได้');

// ---- โปรไฟล์ของฉัน, เปลี่ยนรหัสผ่าน, การเข้าเวรอัตโนมัติ
async function jpegFit(blob,max){
  let bmp;try{bmp=await createImageBitmap(blob,{imageOrientation:'from-image'})}catch(e){throw new Error('เปิดรูปนี้ไม่ได้ ลองรูปแบบ JPEG หรือ PNG')}
  const k=Math.min(1,max/Math.max(bmp.width,bmp.height)),w=Math.round(bmp.width*k),hh=Math.round(bmp.height*k);
  const cv=document.createElement('canvas');cv.width=w;cv.height=hh;const c=cv.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,w,hh);c.drawImage(bmp,0,0,w,hh);
  return new Promise((res,rej)=>cv.toBlob(b=>b?res(b):rej(new Error('แปลงรูปไม่สำเร็จ')),'image/jpeg',0.85));
}
const AVATAR_COLORS=['#742923','#A8443A','#B07A2A','#4F9A63','#3F7FB8','#6B5CA5','#4A5B6B','#C2185B'];
function openMyProfile(onClose){
  const L=sfLayer('โปรไฟล์ของฉัน',onClose);
  let uploading=false;
  const profile=draftCard({title:'โปรไฟล์',load:()=>rpc('inbox_my_profile',{}),
    draft:p=>({nick:p.display_name||'',full:p.full_name||'',phone:p.phone||'',color:p.avatar_color||AVATAR_COLORS[0]}),
    invalid:d=>d.nick.trim()?'':'ต้องมีชื่อเล่น',
    fields:(d,ctx)=>{
      const p=ctx.data,src=p.avatar_url?pubUrl(p.avatar_url):null;
      const pic=src?h('img',{class:'avatarpic',src,alt:'รูปโปรไฟล์'}):h('div',{class:'avatarpic',style:'background:'+d.color},(d.nick||'?').slice(0,1));
      const file=h('input',{type:'file',accept:'image/*',style:'display:none',onchange:()=>{const f=file.files[0];file.value='';if(f)setPicture(f)}});
      const swatches=h('div',{class:'swatches'},...AVATAR_COLORS.map(c=>h('button',{type:'button',class:'swatch'+(d.color.toLowerCase()===c.toLowerCase()?' on':''),style:'background:'+c,'aria-label':'สี '+c,
        onclick:()=>{d.color=c;ctx.redraw()}})));
      return [h('div',{class:'avatarrow'},pic,h('div',{class:'avataracts'},
          h('button',{type:'button',class:'sumbtn small',disabled:uploading,onclick:()=>file.click()},uploading?'กำลังอัปโหลด…':'เลือกรูป'),
          p.avatar_url?h('button',{type:'button',class:'linkbtn danger',disabled:uploading,onclick:()=>{if(confirm('ลบรูปโปรไฟล์?'))setPicture(null)}},'ลบรูป'):null,file)),
        sfld('ชื่อเล่น',tin(d.nick,v=>{d.nick=v;ctx.changed()})),sfld('ชื่อ-นามสกุลจริง',tin(d.full,v=>{d.full=v;ctx.changed()})),
        sfld('เบอร์โทร',tin(d.phone,v=>{d.phone=v;ctx.changed()},{mode:'tel',type:'tel'})),
        h('div',{class:'fld'},h('span',null,'สีรูปโปรไฟล์'),swatches),h('div',{class:'meta',style:'display:block'},'รูปโปรไฟล์ย่อเหลือ 256 px อัตโนมัติ')]},
    save:d=>rpc('inbox_update_my_profile',{p_display_name:d.nick,p_full_name:d.full,p_phone:d.phone,p_color:d.color}),
    after:p=>{if(S.session&&p.display_name){S.session.name=p.display_name;saveSession(S.session)}},
    saveTitle:'บันทึกโปรไฟล์',done:'บันทึกโปรไฟล์แล้ว'});
  async function setPicture(f){
    uploading=true;profile.setData(profile.data);
    try{
      let path=null;
      if(f){
        const blob=await jpegFit(f,256),p=profile.data;
        path='avatars/'+String(p.id).toLowerCase()+'-'+Date.now()+'.jpg';
        await authed(async()=>{const r=await fetch(SB+'/storage/v1/object/portfolio/'+path,{method:'POST',headers:{apikey:S.session.publicKey,Authorization:'Bearer '+S.session.token,'Content-Type':'image/jpeg','x-upsert':'false'},body:blob,credentials:'omit',referrerPolicy:'no-referrer'});
          if(!r.ok)throw new ApiError(r.status,'อัปโหลดรูปไม่สำเร็จ กรุณาลองใหม่')});
      }
      const fresh=await rpc('inbox_set_my_avatar',{p_path:path});uploading=false;profile.setData(fresh);toast(f?'เปลี่ยนรูปโปรไฟล์แล้ว':'ลบรูปโปรไฟล์แล้ว');
    }catch(e){uploading=false;profile.setData(profile.data);toast(e.message)}
  }
  L.body.append(profile,passwordCard(),idleCard());
}
function passwordCard(){
  const v={cur:'',next:'',conf:''};let busy=false;
  const msg=h('div'),btn=h('button',{type:'button',class:'primary small'},'เปลี่ยนรหัสผ่าน');
  const problem=()=>{if(!v.next)return '';if(v.next.length<12)return 'รหัสผ่านใหม่ต้องยาวอย่างน้อย 12 ตัวอักษร';if(new TextEncoder().encode(v.next).length>72)return 'รหัสผ่านใหม่ยาวเกินไป';
    if(v.next===v.cur)return 'รหัสผ่านใหม่ต้องไม่ซ้ำรหัสเดิม';if(v.conf&&v.conf!==v.next)return 'ยืนยันรหัสผ่านไม่ตรงกัน';return ''};
  const upd=()=>{const p=problem();msg.replaceChildren(...(p?[h('div',{class:'meta over',style:'display:block'},p)]:[]));btn.disabled=busy||!v.cur||!v.next||v.conf!==v.next||!!p};
  const pw=(k,label,ac)=>sfld(label,tin('',x=>{v[k]=x;upd()},{type:'password',ac}));
  const inputs=[pw('cur','รหัสผ่านปัจจุบัน','current-password'),pw('next','รหัสผ่านใหม่ (อย่างน้อย 12 ตัวอักษร)','new-password'),pw('conf','ยืนยันรหัสผ่านใหม่','new-password')];
  // Not through api(): a wrong current password answers 401, which must not sign this phone out.
  btn.onclick=async()=>{
    busy=true;upd();btn.textContent='กำลังเปลี่ยน…';
    try{
      try{await ensureFresh()}catch(e){if(signInEnded(e)){logout(true);return}throw e}
      await post(API+'/v1/password',{current:v.cur,next:v.next},{Authorization:'Bearer '+S.session.token});
      v.cur=v.next=v.conf='';for(const f of inputs)f.querySelector('input').value='';
      msg.replaceChildren(h('div',{class:'note'},'เปลี่ยนรหัสผ่านแล้ว เครื่องอื่นที่เข้าระบบด้วยบัญชีนี้จะออกจากระบบ'));toast('เปลี่ยนรหัสผ่านแล้ว');
    }catch(e){
      if(signInEnded(e)&&!/รหัสผ่าน/.test(e.message||'')){logout(true);return}
      msg.replaceChildren(h('div',{class:'note err'},e.status===429?'ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่':e.message));
    }
    busy=false;btn.textContent='เปลี่ยนรหัสผ่าน';btn.disabled=busy||!v.cur||!v.next||v.conf!==v.next||!!problem();
  };
  upd();
  return h('div',{class:'ocard setcard'},h('b',null,'เปลี่ยนรหัสผ่าน'),h('div',{class:'meta',style:'display:block'},'ใช้กับทั้งแอปและระบบออเดอร์ เครื่องอื่นจะออกจากระบบ'),...inputs,msg,btn);
}
function idleCard(){
  const me=meAdmin(),cur=me&&me.idle_minutes||15;let val=String(cur),busy=false;
  const msg=h('div'),btn=h('button',{type:'button',class:'primary small'},'บันทึกเวลาออกเวร');
  const upd=()=>{const n=intIn(val,1,120);msg.replaceChildren(...(n==null?[h('div',{class:'meta over',style:'display:block'},'ใส่ 1–120 นาที')]:[]));btn.disabled=busy||n==null};
  btn.onclick=async()=>{busy=true;upd();try{await api('/v1/preferences',{idleMinutes:intIn(val,1,120)});toast('บันทึกเวลาออกเวรแล้ว');poll(true)}catch(e){toast(e.message)}busy=false;upd()};
  upd();
  return h('div',{class:'ocard setcard'},h('b',null,'การเข้าเวรอัตโนมัติ'),
    h('div',{class:'meta',style:'display:block'},'เมื่อกดยืนยันตอบข้อความหรือส่งรูป ระบบจะเข้าเวรและรับแชทให้เอง หากมีผู้ดูแลอื่นต้องส่งต่อก่อน'),
    sfld('ออกเวรเมื่อไม่ใช้งานแอป (นาที)',tin(val,x=>{val=x;upd()},{mode:'numeric'}),'เริ่มต้น 15 นาที • เมื่อออกเวร แชทที่คุณดูแลจะกลับคิวกลาง โดยร่างยังอยู่'),msg,btn);
}

// ---- ร้าน: production days, deposit and price summary for everyone (the owner edits); the owner's shop settings
function openShopSettings(onClose){
  const L=sfLayer('ตั้งค่าร้าน',onClose),owner=S.session.role==='owner';
  const production=draftCard({title:'วันผลิตสำหรับยืนยันสั่งงาน',desc:'ใช้คำนวณวันผลิตเสร็จตอนยืนยันสั่งงานจากแชท นับเป็นวันปฏิทิน',
    load:()=>rpc('inbox_production_settings',{}),canEdit:s=>s.can_edit===true,
    draft:s=>({min:String(s.production_days_min),max:String(s.production_days_max),up:!!s.assume_upcountry}),
    invalid:d=>{const a=intIn(d.min,1,60),b=intIn(d.max,1,60);return a==null||b==null?'วันผลิตต้องเป็น 1–60 วัน':a>b?'วันเร็วสุดต้องไม่เกินวันช้าสุด':''},
    fields:(d,c)=>{const off=!c.edit,up=h('input',{type:'checkbox',checked:d.up,disabled:off,onchange:()=>{d.up=up.checked;c.changed()}});
      return [h('div',{class:'pmpair'},sfld('ผลิตเสร็จเร็วสุด (วัน)',tin(d.min,v=>{d.min=v;c.changed()},{mode:'numeric',off})),sfld('ผลิตเสร็จช้าสุด (วัน)',tin(d.max,v=>{d.max=v;c.changed()},{mode:'numeric',off}))),
        h('label',{class:'chk'},up,' ยังไม่รู้ปลายทาง ให้คิดเวลาขนส่งแบบต่างจังหวัดไว้ก่อน'),off?onlyOwner.cloneNode(true):null]},
    save:d=>rpc('inbox_set_production_settings',{p_min:intIn(d.min,1,60),p_max:intIn(d.max,1,60),p_assume_upcountry:d.up}),saveTitle:'บันทึกวันผลิต',done:'บันทึกวันผลิตแล้ว'});
  const deposit=draftCard({title:'มัดจำ',desc:'บอทใช้กติกานี้ตอบลูกค้าเรื่องมัดจำ',load:()=>rpc('inbox_deposit_settings',{}),canEdit:s=>s.can_edit===true,
    draft:s=>({t:plainNum(s.threshold),p:String(s.percent)}),
    invalid:d=>numOk(d.t,0,1000000)==null||intIn(d.p,1,100)==null?'ยอด 0–1,000,000 บาท และมัดจำ 1–100%':'',
    fields:(d,c)=>{const off=!c.edit;return [h('div',{class:'pmpair'},sfld('ยอดรวมเกิน (บาท)',tin(d.t,v=>{d.t=v;c.changed()},{mode:'decimal',off})),sfld('มัดจำ (%)',tin(d.p,v=>{d.p=v;c.changed()},{mode:'numeric',off}))),
      h('div',{class:'meta',style:'display:block'},'ยอดไม่เกินนี้ไม่ต้องมัดจำ: คอนเฟิร์มแบบก่อนแล้วชำระเต็มเพื่อสั่งผลิต · เกินนี้มัดจำก่อน ที่เหลือชำระตอนคอนเฟิร์มแบบ'),off?onlyOwner.cloneNode(true):null]},
    save:d=>rpc('inbox_set_deposit_settings',{p_threshold:numOk(d.t,0,1000000),p_percent:intIn(d.p,1,100)}),saveTitle:'บันทึกกติกามัดจำ',done:'บันทึกกติกามัดจำแล้ว'});
  const summary=draftCard({title:'ข้อความสรุปราคา',desc:'ข้อความของปุ่ม สรุปราคา ในออเดอร์',load:()=>rpc('inbox_price_summary_settings',{}),canEdit:s=>s.can_edit===true,
    draft:s=>({item_line:s.item_line||'',summary:s.summary||'',with_payment:s.with_payment||'',shipping:{...(s.shipping||{})}}),
    fields:(d,c)=>{const off=!c.edit;return [h('div',{class:'meta',style:'display:block'},'ใช้ {ชื่อ} แทนข้อมูลของออเดอร์ — บรรทัดสินค้า: {สินค้า} {ขนาด} {จำนวน} {ราคา} · ข้อความสรุป: {รายการ} {ส่วนลด} {จัดส่ง} {ค่าส่ง} {ยอดรวม} {วันส่งงาน} {เลขออเดอร์} · พร้อมช่องทางโอน: {สรุปรายการ} ด้วย'),
      sfld('บรรทัดสินค้า (ต่อ 1 รายการ)',tin(d.item_line,v=>{d.item_line=v;c.changed()},{off})),
      sfld('สรุปรายการ',tin(d.summary,v=>{d.summary=v;c.changed()},{area:true,rows:5,off})),
      sfld('สรุปรายการ + ช่องทางโอนเงิน',tin(d.with_payment,v=>{d.with_payment=v;c.changed()},{area:true,rows:9,off})),
      h('div',{class:'setsub'},'ข้อความวิธีจัดส่ง ({ค่าส่ง} ใช้ได้)'),
      ...SHIP_METHODS.map(([k,l])=>sfld(l,tin(d.shipping[k]||'',v=>{d.shipping[k]=v;c.changed()},{off}))),off?onlyOwner.cloneNode(true):null]},
    // The whole shipping map goes back, so a method this screen does not list keeps its text.
    save:d=>rpc('inbox_set_price_summary_settings',{p_settings:{item_line:d.item_line,summary:d.summary,with_payment:d.with_payment,shipping:d.shipping}}),done:'บันทึกข้อความสรุปราคาแล้ว'});
  L.body.append(production,deposit,summary);
  if(!owner){L.body.append(h('div',{class:'meta',style:'display:block;padding:0 4px'},'เวลาผลิต วิธีจัดส่ง วันหยุด ข้อความลัดของร้าน และแท็กคลังผลงาน เฉพาะเจ้าของร้านตั้งค่าได้'));return}
  // Owner: one draft for production, shipping and holidays (they save together, like the Mac app), then quick texts and tags.
  const qt=h('div',{class:'ocard setcard'}),tags=h('div',{class:'ocard setcard'});
  const shop=draftCard({title:'เวลาผลิต จัดส่ง และวันหยุด',desc:'ใช้วางแผนย้อนจากวันใช้งาน • ระบบข้ามวันหยุดตอนคำนวณวันผลิต',load:()=>rpc('inbox_shop_settings',{}),
    draft:s=>({art:String(s.production_days_with_artwork),design:String(s.production_days_with_design),cap:String(s.daily_capacity),
      rules:(s.courier_rules||[]).map(r=>({method:r.method,label:r.label||'',fee:r.fee==null?'':plainNum(r.fee),cutoff_time:r.cutoff_time||'',transit_days:String(r.transit_days??0),
        up:r.transit_days_upcountry==null?'':String(r.transit_days_upcountry),ships_on_days:(r.ships_on_days||[]).slice().sort()})),holidays:(s.shop_holidays||[]).slice()}),
    invalid:d=>{
      if(intIn(d.art,0,60)==null||intIn(d.design,0,60)==null)return 'วันผลิตต้องเป็น 0–60 วัน';
      if(intIn(d.cap,1,500)==null)return 'คิวผลิตต่อวัน 1–500 ชิ้น';
      for(const r of d.rules){const n=shipName(r.method);
        if(!r.label.trim())return 'ใส่ชื่อที่แสดงของ '+n;
        if(r.fee.trim()&&numOk(r.fee,0,100000)==null)return 'ค่าส่ง '+n+' ต้องเป็นตัวเลข (เว้นว่าง = ตามจริง)';
        if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.cutoff_time.trim()))return 'เวลาตัดรอบ '+n+' ต้องเป็นแบบ 15:00';
        if(intIn(r.transit_days,0,60)==null||(r.up.trim()&&intIn(r.up,0,60)==null))return 'วันขนส่ง '+n+' ต้องเป็นจำนวนเต็ม 0–60'}
      return ''},
    fields:(d,c)=>{
      const add=h('input',{type:'date'});
      return [h('div',{class:'setsub'},'เวลาผลิต และคิวงาน'),
        h('div',{class:'pmpair'},sfld('ลูกค้าส่งไฟล์มาเอง (วัน)',tin(d.art,v=>{d.art=v;c.changed()},{mode:'numeric'})),sfld('ร้านออกแบบให้ (วัน)',tin(d.design,v=>{d.design=v;c.changed()},{mode:'numeric'}))),
        sfld('คิวผลิตต่อวัน (ชิ้น)',tin(d.cap,v=>{d.cap=v;c.changed()},{mode:'numeric'})),
        h('div',{class:'setsub'},'วิธีจัดส่ง'),
        ...d.rules.map(r=>h('div',{class:'shiprule'},h('div',{class:'pmname'},h('span',{class:'wtag',style:'--c:var(--accent)'},shipName(r.method))),
          sfld('ชื่อที่แสดง',tin(r.label,v=>{r.label=v;c.changed()})),
          h('div',{class:'pmpair'},sfld('ค่าส่ง (บาท)',tin(r.fee,v=>{r.fee=v;c.changed()},{mode:'decimal',ph:'ตามจริง'})),sfld('ตัดรอบส่ง',tin(r.cutoff_time,v=>{r.cutoff_time=v;c.changed()},{ph:'15:00'}))),
          h('div',{class:'pmpair'},sfld('ถึงมือลูกค้า (วัน)',tin(r.transit_days,v=>{r.transit_days=v;c.changed()},{mode:'numeric'})),sfld('ต่างจังหวัด (วัน)',tin(r.up,v=>{r.up=v;c.changed()},{mode:'numeric',ph:'-'}))),
          h('div',{class:'fld'},h('span',null,'วันที่ส่งได้'),h('div',{class:'daychips'},...WEEK_TH.map((w,i)=>h('button',{type:'button',class:'fchip'+(r.ships_on_days.includes(i)?' on':''),
            onclick:()=>{r.ships_on_days=r.ships_on_days.includes(i)?r.ships_on_days.filter(x=>x!==i):[...r.ships_on_days,i].sort();c.redraw()}},w)))))),
        h('div',{class:'setsub'},'วันหยุดร้าน'),
        d.holidays.length?h('div',{class:'daychips'},...d.holidays.map(x=>h('span',{class:'holchip'},holidayText(x),h('button',{type:'button','aria-label':'ลบวันหยุด '+x,onclick:()=>{d.holidays=d.holidays.filter(y=>y!==x);c.redraw()}},'×')))):h('div',{class:'meta'},'ยังไม่มีวันหยุด'),
        h('div',{class:'holadd'},add,h('button',{type:'button',class:'sumbtn small',onclick:()=>{const v=add.value;if(!v)return;if(!d.holidays.includes(v))d.holidays=[...d.holidays,v].sort();c.redraw()}},'เพิ่มวันหยุด'))]},
    save:d=>rpc('inbox_update_shop_settings',{p_patch:{production_days_with_artwork:intIn(d.art,0,60),production_days_with_design:intIn(d.design,0,60),daily_capacity:intIn(d.cap,1,500),
      courier_rules:d.rules.map(r=>{const o={method:r.method,label:r.label.trim(),fee:r.fee.trim()?numOk(r.fee,0,100000):null,cutoff_time:r.cutoff_time.trim(),transit_days:intIn(r.transit_days,0,60),ships_on_days:r.ships_on_days};
        if(r.up.trim())o.transit_days_upcountry=intIn(r.up,0,60);return o}),shop_holidays:d.holidays}}),
    saveTitle:'บันทึกตั้งค่าร้าน',done:'บันทึกตั้งค่าร้านแล้ว'});
  // Quick texts and tags save on their own (their own keys) and pass the fresh settings to the other cards.
  const fresh=s=>shop.setData(s);
  const firstLoad=shop.setData;shop.setData=(s,r)=>{firstLoad(s,r);drawQt(s);drawTags(s)};
  function drawQt(s){
    const list=s.quick_texts||[];
    qt.replaceChildren(h('div',{class:'otop'},h('b',null,'ข้อความลัดของร้าน'),h('button',{type:'button',class:'sumbtn small',onclick:()=>editShopTexts(list,fresh)},'แก้ไข')),
      h('div',{class:'meta',style:'display:block'},'ทุกคนเห็นเหมือนกัน เช่น ที่อยู่ร้าน เลขบัญชี ใช้ในช่องตอบแชท • '+list.length+' ข้อความ'),
      ...(list.length?list.map(q=>h('div',{class:'qtrow'},h('b',null,q.label),h('small',null,q.body))):[h('div',{class:'meta'},'ยังไม่มีข้อความลัดของร้าน')]));
  }
  async function tagAct(fn,msg){try{await fn();toast(msg);fresh(await rpc('inbox_shop_settings',{}))}catch(e){toast(e.message)}}
  const saveTags=list=>tagAct(()=>rpc('inbox_update_shop_settings',{p_patch:{portfolio_tags:list}}),'บันทึกแท็กแล้ว');
  function drawTags(s){
    const t=(s.tags||[]).map(x=>x.tag),input=h('input',{type:'text',placeholder:'เพิ่มแท็ก'});
    tags.replaceChildren(h('b',null,'แท็กคลังผลงาน ('+t.length+')'),h('div',{class:'meta',style:'display:block'},'ใช้ตอนอัปโหลดรูปและกรองรูป'),
      ...(s.tags||[]).map((x,i)=>h('div',{class:'pmrow'},
        h('div',{class:'pmarrows'},h('button',{type:'button','aria-label':'เลื่อนขึ้น',disabled:i===0,onclick:()=>{const a=t.slice();[a[i-1],a[i]]=[a[i],a[i-1]];saveTags(a)}},'▲'),
          h('button',{type:'button','aria-label':'เลื่อนลง',disabled:i===t.length-1,onclick:()=>{const a=t.slice();[a[i+1],a[i]]=[a[i],a[i+1]];saveTags(a)}},'▼')),
        h('div',{class:'pmmain'},h('div',{class:'pmname'},h('span',null,x.tag),h('small',{class:'meta'},x.count+' รูป'))),
        h('button',{type:'button',class:'pmic','aria-label':'เปลี่ยนชื่อแท็ก '+x.tag,onclick:()=>{
          const to=(prompt('เปลี่ยนชื่อแท็ก “'+x.tag+'” เป็น\n(ตั้งชื่อซ้ำแท็กเดิมเพื่อรวมกัน)',x.tag)||'').trim();
          if(!to||to===x.tag)return;
          if(t.includes(to)&&!confirm('รวมแท็ก “'+x.tag+'” เข้ากับ “'+to+'”? รูป '+x.count+' รูปจะเปลี่ยนแท็ก ย้อนกลับไม่ได้'))return;
          tagAct(()=>rpc('inbox_rename_tag',{p_from:x.tag,p_to:to}),'เปลี่ยนชื่อแท็กแล้ว')}},'✎'),
        h('button',{type:'button',class:'pmic danger','aria-label':'ลบแท็ก '+x.tag,onclick:()=>{
          if(confirm('ลบแท็ก “'+x.tag+'”? จะลบออกจากรายการและจากรูปทุกใบ ('+x.count+' รูป) ย้อนกลับไม่ได้'))tagAct(()=>rpc('inbox_delete_tag',{p_tag:x.tag}),'ลบแท็ก “'+x.tag+'” แล้ว')}},'🗑'))),
      h('div',{class:'holadd'},input,h('button',{type:'button',class:'sumbtn small',onclick:()=>{const v=input.value.trim();if(v&&!t.includes(v))saveTags([...t,v])}},'เพิ่ม')),
      ...((s.unlisted_tags||[]).length?[h('div',{class:'meta',style:'display:block'},'แท็กที่มีในรูปแต่ยังไม่อยู่ในรายการ'),
        h('div',{class:'daychips'},...s.unlisted_tags.map(x=>h('button',{type:'button',class:'fchip',onclick:()=>saveTags([...t,x.tag])},'+ '+x.tag+' ('+x.count+')')))]:[]));
  }
  qt.append(h('div',{class:'spin'}));tags.append(h('div',{class:'spin'}));
  L.body.append(shop,qt,tags);
}
function editShopTexts(initial,onSaved){
  const rows=initial.map(q=>({id:q.id,label:q.label||'',body:q.body||''}));
  const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>ov.remove();
  const list=h('div',{class:'qtedit'}),count=h('small',{class:'meta'}),err=h('div'),ok=h('button',{type:'button',class:'primary'},'บันทึก');
  const addBtn=h('button',{type:'button',class:'sumbtn small',onclick:()=>{rows.push({id:uuid().toLowerCase(),label:'',body:''});draw()}},'+ เพิ่มข้อความ');
  function draw(){
    list.replaceChildren(...rows.map(r=>h('div',{class:'qtcard'},
      h('div',{class:'holadd'},(()=>{const i=tin(r.label,v=>{r.label=v.slice(0,40)},{ph:'ชื่อปุ่ม เช่น ที่อยู่ร้าน'});i.maxLength=40;return i})(),
        h('button',{type:'button',class:'pmic danger','aria-label':'ลบข้อความ '+r.label,onclick:()=>{rows.splice(rows.indexOf(r),1);draw()}},'🗑')),
      (()=>{const t=tin(r.body,v=>{r.body=v.slice(0,2000)},{area:true,rows:3,ph:'ข้อความ'});t.maxLength=2000;return t})())),
      ...(rows.length?[]:[h('div',{class:'empty small'},'ยังไม่มีข้อความ')]));
    count.textContent=rows.length+'/20';addBtn.disabled=rows.length>=20;
  }
  ok.onclick=async()=>{
    if(rows.some(r=>!r.label.trim()||!r.body.trim())){err.replaceChildren(h('div',{class:'note err'},'ใส่ชื่อปุ่มและข้อความให้ครบทุกอัน หรือลบอันที่ไม่ใช้'));return}
    ok.disabled=true;ok.textContent='กำลังบันทึก…';err.replaceChildren();
    try{const s=await rpc('inbox_update_shop_settings',{p_patch:{quick_texts:rows.map(r=>({id:r.id,label:r.label.trim(),body:r.body}))}});
      done();toast('บันทึกข้อความลัดของร้านแล้ว '+(s.quick_texts||[]).length+' รายการ');onSaved(s)}
    catch(e){err.replaceChildren(h('div',{class:'note err'},e.message));ok.disabled=false;ok.textContent='บันทึก'}
  };
  draw();
  ov.append(h('div',{class:'sheet tall'},sheetHead('ข้อความลัดของร้าน',done),h('div',{class:'meta',style:'display:block'},'ทุกคนเห็นข้อความเหล่านี้ เช่น ที่อยู่ร้าน เลขบัญชี'),list,h('div',{class:'holadd'},addBtn,count),err,ok));
  ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);
}
// ---- จัดการสินค้า › ส่วนลดและราคาขนาดพิเศษ (owner): the Mac สินค้า tab's lower half.
function productExtrasCard(after){
  let rkey=0;
  return draftCard({title:'ส่วนลด และราคาขนาดพิเศษ',desc:'เพดานส่วนลดของแอดมิน (เกินต้องให้เจ้าของร้านอนุมัติ) · ราคาขนาดพิเศษ = สูง × กว้าง (ซม.) × ตัวคูณ',
    load:()=>rpc('inbox_shop_settings',{}),
    draft:s=>({max:plainNum(s.max_discount_percent_admin),reasons:(s.discount_reasons||[]).join(', '),
      rates:(s.custom_size_rates||[{id:'default',name:'มาตรฐาน',rate:s.custom_size_rate??0.1}]).map(r=>({key:'k'+(rkey++),id:r.id,name:r.name,rate:String(r.rate)}))}),
    invalid:d=>{if(numOk(d.max,0,100)==null)return 'เพดานส่วนลดต้องเป็นตัวเลข 0–100';
      for(const r of d.rates){if(!r.name.trim())return 'ใส่ชื่อตัวคูณให้ครบ';if(numOk(r.rate,0,100)==null)return 'ตัวคูณ “'+r.name.trim()+'” ต้องเป็นตัวเลข 0–100'}return ''},
    fields:(d,c)=>{const s=c.data,multi=s.custom_size_rates!=null,used=s.custom_size_rate_used||{};
      return [h('div',{class:'pmpair'},sfld('เพดานส่วนลดของแอดมิน (%)',tin(d.max,v=>{d.max=v;c.changed()},{mode:'decimal',ph:'15'})),h('span')),
        sfld('เหตุผลส่วนลดที่ใช้บ่อย',tin(d.reasons,v=>{d.reasons=v;c.changed()},{ph:'ลูกค้าประจำ, โปรโมชั่น'}),'คั่นด้วยจุลภาค (,)'),
        h('div',{class:'setsub'},'ตัวคูณราคาขนาดพิเศษ'),
        ...d.rates.map((r,i)=>{const n=r.id&&used[r.id]||0,ex=numIn(r.rate);return h('div',{class:'shiprule'},
          h('div',{class:'pmname'},i===0?h('span',{class:'wtag',style:'--c:var(--muted)'},'ค่าเริ่มต้น'):null,n?h('small',{class:'meta'},'ใช้ใน '+n+' สินค้า'):null,
            i>0?h('button',{type:'button',class:'linkbtn danger',style:'margin-left:auto',onclick:()=>{if(n&&!confirm('ลบตัวคูณนี้? สินค้า '+n+' รายการที่ใช้อยู่จะกลับไปใช้ค่าเริ่มต้น (มีผลเมื่อกดบันทึก)'))return;d.rates.splice(i,1);c.redraw()}},'ลบ'):null),
          h('div',{class:'pmpair'},sfld('ชื่อ',tin(r.name,v=>{r.name=v;c.changed()},{ph:'เช่น ไวนิล'})),
            sfld('ตัวคูณ',tin(r.rate,v=>{r.rate=v;c.changed()},{mode:'decimal',ph:'0.1'}),Number.isFinite(ex)&&ex!=null?'สูง 200 กว้าง 100 = '+shopMoney(200*100*ex)+' บาท':null)))}),
        multi&&d.rates.length<20?h('button',{type:'button',class:'linkbtn pmadd',onclick:()=>{d.rates.push({key:'k'+(rkey++),id:null,name:'',rate:''});c.redraw()}},'+ เพิ่มตัวคูณ'):null,
        multi?null:h('div',{class:'meta',style:'display:block'},'ระบบกลางยังไม่รองรับตัวคูณหลายแบบ')]},
    save:(d,s)=>{
      const rates=d.rates.map(r=>{const o={name:r.name.trim(),rate:numOk(r.rate,0,100)};if(r.id)o.id=r.id;return o});
      const p={max_discount_percent_admin:numOk(d.max,0,100),discount_reasons:d.reasons.split(',').map(x=>x.trim()).filter(Boolean)};
      if(s.custom_size_rates!=null)p.custom_size_rates=rates;else if(rates.length)p.custom_size_rate=rates[0].rate;
      return rpc('inbox_update_shop_settings',{p_patch:p})},
    after,done:'บันทึกแล้ว'});
}
// ---- ผู้ใช้และแอดมิน (owner): shop accounts with their Inbox access on the same row.
const ROLE_TH={owner:'เจ้าของร้าน',admin:'แอดมิน',production:'ฝ่ายผลิต'};
function openShopUsers(onClose){
  const L=sfLayer('ผู้ใช้และแอดมิน',onClose);
  let data=null,busy=false;
  const inboxOf=id=>(S.state&&S.state.admins||[]).find(a=>String(a.id).toLowerCase()===String(id).toLowerCase());
  const badge=(t,c)=>h('span',{class:'wtag',style:'--c:'+c},t);
  const inboxBadge=a=>a.active?badge('Inbox ใช้งานอยู่','var(--ok)'):badge('Inbox ถูกระงับ','var(--danger)');
  async function act(fn,msg){busy=true;draw();try{const r=await fn();if(r&&r.users)data=r;if(msg)toast(msg)}catch(e){toast(e.message)}busy=false;draw()}
  async function inbox(a,on){
    if(!on&&!confirm('ระงับ Inbox ของ '+a.name+'?\n\nออกจากระบบทันที และแชทที่ดูแลอยู่กลับเข้าคิวกลาง'))return;
    await act(async()=>{await api('/v1/admins/active',{id:a.id,active:on});await poll(true)},on?'เปิด Inbox ของ '+a.name+' แล้ว':'ระงับ Inbox ของ '+a.name+' แล้ว');
  }
  function draw(){
    if(!data){return}
    const known=new Set(data.users.map(u=>String(u.id).toLowerCase()));
    const inboxOnly=(S.state&&S.state.admins||[]).filter(a=>!known.has(String(a.id).toLowerCase()));
    L.body.replaceChildren(h('div',{class:'pmhead'},h('div',{class:'meta',style:'display:block;flex:1'},'บัญชีร้าน: เข้าแอปร้านและระบบออเดอร์ • Inbox: เข้าแอปนี้ ระงับแล้วออกจากระบบทันที'),
        h('button',{type:'button',class:'sumbtn small go',disabled:busy,onclick:addUser},'+ เพิ่มผู้ใช้')),
      ...data.users.map(u=>{
        const me=String(u.id)===String(data.me),a=inboxOf(u.id);
        const role=h('select',{disabled:busy||me,'aria-label':'สิทธิ์ของ '+u.display_name},...Object.entries(ROLE_TH).map(([k,l])=>h('option',{value:k},l)));role.value=u.role;
        role.onchange=()=>{const to=role.value;if(!confirm('เปลี่ยนสิทธิ์ของ '+u.display_name+' เป็น '+ROLE_TH[to]+'?')){role.value=u.role;return}
          act(()=>rpc('inbox_set_user_role',{p_user:u.id,p_role:to,p_active:u.is_active}),'บันทึกสิทธิ์ของ '+u.display_name+' แล้ว')};
        const acct=h('input',{type:'checkbox',checked:u.is_active,disabled:busy||me,'aria-label':'บัญชีร้านของ '+u.display_name,onchange:()=>{
          if(!acct.checked&&!confirm('ปิดบัญชีร้านของ '+u.display_name+'?')){acct.checked=true;return}
          act(()=>rpc('inbox_set_user_role',{p_user:u.id,p_role:u.role,p_active:acct.checked}),'บันทึกสิทธิ์ของ '+u.display_name+' แล้ว')}});
        const sub=[u.full_name,u.phone].filter(Boolean).join(' • ');
        return h('div',{class:'ocard usercard'+(u.is_active?'':' off')},
          h('div',{class:'otop'},h('b',null,u.display_name+(me?' (ฉัน)':'')),h('button',{type:'button',class:'pmic','aria-label':'แก้ชื่อและเบอร์ของ '+u.display_name,disabled:busy,onclick:()=>editUser(u)},'✎')),
          sub?h('small',{class:'meta'},sub):null,
          h('div',{class:'pmname'},a?inboxBadge(a):badge('ไม่ได้ใช้ Inbox','var(--muted)'),u.is_active?null:badge('ปิดบัญชีร้าน','var(--danger)')),
          h('div',{class:'userctl'},h('label',{class:'fld'},h('span',null,'สิทธิ์'),role),h('label',{class:'chk'},acct,' บัญชีร้าน'),
            a&&!me?h('button',{type:'button',class:'sumbtn small',disabled:busy,onclick:()=>inbox(a,!a.active)},a.active?'ระงับ Inbox':'เปิด Inbox'):null));
      }),
      ...inboxOnly.map(a=>h('div',{class:'ocard usercard'},h('div',{class:'otop'},h('b',null,a.name),badge('ไม่มีบัญชีร้าน','var(--muted)')),
        h('div',{class:'pmname'},inboxBadge(a)),a.id!==S.session.id?h('div',{class:'userctl'},h('button',{type:'button',class:'sumbtn small',disabled:busy,onclick:()=>inbox(a,!a.active)},a.active?'ระงับ Inbox':'เปิด Inbox')):null)));
  }
  function editUser(u){
    const v={nick:u.display_name,full:u.full_name||'',phone:u.phone||''};
    const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>ov.remove(),err=h('div'),ok=h('button',{type:'button',class:'primary'},'บันทึก');
    ok.onclick=async()=>{if(!v.nick.trim()){err.replaceChildren(h('div',{class:'note err'},'ต้องมีชื่อเล่น'));return}
      ok.disabled=true;try{data=await rpc('inbox_update_user',{p_user:u.id,p_display_name:v.nick,p_full_name:v.full,p_phone:v.phone});done();toast('บันทึกแล้ว');draw()}
      catch(e){err.replaceChildren(h('div',{class:'note err'},e.message));ok.disabled=false}};
    ov.append(h('div',{class:'sheet'},sheetHead('แก้ข้อมูลผู้ใช้',done),sfld('ชื่อเล่น',tin(v.nick,x=>v.nick=x)),sfld('ชื่อ-นามสกุลจริง',tin(v.full,x=>v.full=x)),
      sfld('เบอร์โทร',tin(v.phone,x=>v.phone=x,{mode:'tel',type:'tel'})),err,ok));
    ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);
  }
  function addUser(){
    const v={id:'',name:'',pw:''};
    const ov=h('div',{class:'overlay',style:'z-index:60'}),done=()=>ov.remove(),err=h('div'),ok=h('button',{type:'button',class:'primary'},'เพิ่มผู้ใช้');
    ok.onclick=async()=>{
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.id.trim())||!v.name.trim()){err.replaceChildren(h('div',{class:'note err'},'กรอกอีเมลและชื่อที่แสดงให้ถูกต้อง'));return}
      if(v.pw&&v.pw.length<12){err.replaceChildren(h('div',{class:'note err'},'รหัสผ่านสั้นกว่า 12 ตัวอักษร'));return}
      ok.disabled=true;ok.textContent='กำลังเพิ่ม…';
      try{await api('/v1/admins',{id:v.id.trim(),name:v.name.trim(),password:v.pw,role:'admin'});done();toast('เพิ่ม '+v.name.trim()+' แล้ว');await poll(true);load()}
      catch(e){err.replaceChildren(h('div',{class:'note err'},e.message));ok.disabled=false;ok.textContent='เพิ่มผู้ใช้'}};
    ov.append(h('div',{class:'sheet tall'},sheetHead('เพิ่มผู้ใช้',done),h('div',{class:'meta',style:'display:block'},'สร้างบัญชีใหม่ หรือให้บัญชีร้านที่มีอยู่แล้วใช้ Inbox ได้'),
      sfld('อีเมล',tin('',x=>v.id=x,{type:'email',mode:'email',ph:'name@example.com'})),sfld('ชื่อที่แสดง',tin('',x=>v.name=x)),
      sfld('รหัสผ่านเริ่มต้น (บัญชีใหม่)',tin('',x=>v.pw=x,{type:'password',ac:'new-password'}),'อย่างน้อย 12 ตัวอักษร • อีเมลที่มีบัญชีอยู่แล้ว: เว้นว่างไว้ บัญชีจะใช้รหัสเดิม'),
      h('div',{class:'meta',style:'display:block'},'บอกรหัสให้แอดมินไปเปลี่ยนเองในตั้งค่า › โปรไฟล์ • ผู้ใช้ใหม่ได้สิทธิ์แอดมิน เปลี่ยนสิทธิ์ได้ในหน้านี้'),err,ok));
    ov.onclick=e=>{if(e.target===ov)done()};document.body.append(ov);
  }
  async function load(){try{data=await rpc('inbox_shop_settings',{});draw()}catch(e){L.body.replaceChildren(h('div',{class:'note err'},e.message))}}
  L.body.append(h('div',{class:'spin'}));load();
}

// ---- orders linked to this chat
const baht=n=>Number(n||0).toLocaleString('th-TH',{minimumFractionDigits:0,maximumFractionDigits:2})+' บาท';
const STATUS={inquiry:'รอคอนเฟิร์ม',confirmed:'คอนเฟิร์มแล้ว',designing:'กำลังออกแบบ',design_approved:'อนุมัติแบบแล้ว',in_production:'กำลังผลิต',ready_to_ship:'พร้อมส่ง',shipped:'ส่งออกแล้ว',done:'จัดส่งเรียบร้อย',cancelled:'ยกเลิก'};
const SHIP={ems:'EMS',grab_normal:'Grab',grab_from_customer:'Grab (ลูกค้าเรียก)',pickup:'รับที่ร้าน'};
const PAY={paid:'ชำระเต็มแล้ว',deposit:'ชำระมัดจำแล้ว'};
function dateTh(v){if(!v)return '-';const d=Date.parse(String(v).slice(0,10)+'T00:00:00+07:00');return isNaN(d)?String(v):new Date(d).toLocaleDateString('th-TH',{timeZone:tz,day:'numeric',month:'short',year:'numeric'})}
function orderHero(d,opt){
  if(d.status==='cancelled')return h('div',{class:'hero cancelled'},
    h('div',{class:'herotop'},h('span',{class:'herono'},d.order_no),h('span',{class:'herostatus cancel'},'ยกเลิกแล้ว')),
    d.customer_name?h('div',{class:'herocust'},d.customer_name):null,
    h('div',{class:'herototal'},baht(d.total)),
    h('div',{class:'cancelnote'},opt&&opt.cancel_reason?'เหตุผล: '+opt.cancel_reason:'ออเดอร์นี้ถูกยกเลิก ไม่ต้องผลิตหรือส่ง'));
  const paid=d.payment_status==='paid',dep=d.deposit_amount==null?null:Number(d.deposit_amount);
  const due=paid?0:d.payment_status==='deposit'?(dep==null?null:Math.max(0,Number(d.total||0)-dep)):Number(d.total||0);
  return h('div',{class:'hero'},
    h('div',{class:'herotop'},h('span',{class:'herono'},d.order_no),h('span',{class:'herostatus'},STATUS[d.status]||'ไม่ทราบสถานะ')),
    d.customer_name?h('div',{class:'herocust'},d.customer_name):null,
    h('div',{class:'herototal'},baht(d.total)),
    h('div',{class:'heropay'+(paid?' ok':'')},paid?'ชำระครบแล้ว':(PAY[d.payment_status]||'ยังไม่ชำระ')+(due==null?'':' — ค้าง '+baht(due))),
    h('div',{class:'herometa'},h('span',null,'ส่งของ '+dateTh(d.needed_by_date)),dueChip(d.needed_by_date,d.status),h('span',null,SHIP[d.shipping_method]||'ยังไม่เลือกวิธีส่ง')));
}
function orderCard(o,noTop){
  const row=(k,v)=>h('div',{class:'kv'},h('span',null,k),h('b',null,v));
  return h('div',{class:'ocard'},
    noTop?null:h('div',{class:'otop'},h('b',null,o.order_no),h('span',{class:'chip'},STATUS[o.status]||'ไม่ทราบสถานะ')),
    row('ชำระเงิน',PAY[o.payment_status]||'ยังไม่ชำระ'),
    row('วันส่งของ',dateTh(o.needed_by_date)),
    row('จัดส่ง',SHIP[o.shipping_method]||'รอคอนเฟิร์ม'),o.tracking_no?row('เลขพัสดุ',linkText(o.tracking_no)):null,
    h('div',{class:'items'},(o.items||[]).map(i=>h('div',{class:'item'},h('span',null,i.product_name+' '+(i.size_label||'')+' × '+i.quantity),h('span',null,baht(i.line_total))))),
    o.discount_amount?row(discountLabel(o),'-'+baht(o.discount_amount)):null,
    o.rush_fee?row('ค่างานด่วน',baht(o.rush_fee)):null,
    o.shipping_fee?row('ค่าส่ง',baht(o.shipping_fee)):null,
    row('รวม',baht(o.total)),
    S.open?h('button',{type:'button',class:'sumbtn',onclick:ev=>makeSummary(o,ev.target)},'สรุปรายการเป็นรูป + QR'):null);
}

// ---- team chat (same messages as the Mac app)
function mentionBody(m){
  // @names that were picked as mentions open that customer's chat
  const names=(m.mentions||[]).filter(x=>x&&x.name);
  if(!names.length)return linkText(m.body||'');
  const parts=[];let rest=m.body;
  while(rest){
    let best=null;
    for(const x of names){const i=rest.indexOf('@'+x.name);if(i>=0&&(!best||i<best.i))best={i,x}}
    if(!best){parts.push(...linkText(rest));break}
    if(best.i)parts.push(...linkText(rest.slice(0,best.i)));
    const x=best.x;parts.push(h('button',{type:'button',class:'mention',onclick:()=>{closeTeam();openChat(x.conversation)}},'@'+x.name));
    rest=rest.slice(best.i+x.name.length+1);
  }
  return parts;
}
async function teamPeek(){
  try{const f=await rpc('inbox_team_messages',{p_after:2147483647});S.teamUnread=f.unread||0;
    refreshBadges()}catch(e){}
}
function openTeam(){
  S.team={messages:[],reactions:{},rev:null,lastRead:0,els:null,sending:false,mentions:[],attached:null};
  const ta=h('textarea',{rows:1,placeholder:'พิมพ์ถึงทีม • @ เพื่อแท็กลูกค้า',oninput:()=>{ta.style.height='auto';ta.style.height=Math.min(ta.scrollHeight,120)+'px';teamComposer()}});
  const send=h('button',{type:'button',class:'send','aria-label':'ส่ง',disabled:true,onclick:sendTeam},icon('send'));
  const attach=h('button',{type:'button',class:'teamattach','aria-label':'แนบเคสลูกค้า',onclick:pickTeamCase},icon('users'));
  const msgs=h('div',{class:'msgs'});
  const note=h('div',{class:'note err',style:'display:none'});
  const sugg=h('div',{class:'teamsugg',style:'display:none'}),chip=h('div',{class:'teamcase',style:'display:none'});
  S.team.els={ta,send,msgs,note,sugg,chip};
  root.replaceChildren(h('div',{class:'bar'},logoImg(),h('h1',null,'ทีมแอดมิน')),menuTabs('team'),note,msgs,sugg,chip,h('div',{class:'composer'},attach,ta,send));
  listEls=null;updateTeam(true);
}
// customer chats that can be tagged or attached (LINE and Instagram), like the Mac app
function miniAvatar(c){const el=avatarFor(c).cloneNode(true);el.classList.add('sm');const im=el.querySelector('img');if(im)im.onerror=()=>im.remove();return el}
function teamChats(){return S.state?S.state.conversations.filter(c=>/^(line|ig|instagram):/.test(c.id)&&c.customer):[]}
// "@name" being typed at the end of the text
function teamMentionQuery(v){const at=v.lastIndexOf('@');if(at<0)return null;const q=v.slice(at+1);return q.includes('\n')||q.length>30?null:q}
function teamComposer(){
  const t=S.team;if(!t)return;const {ta,send,sugg,chip}=t.els;
  const q=teamMentionQuery(ta.value);
  const list=q==null?[]:teamChats().filter(c=>!q||c.customer.toLowerCase().includes(q.toLowerCase())).slice(0,6);
  sugg.style.display=list.length?'':'none';
  sugg.replaceChildren(...list.map(c=>h('button',{type:'button',class:'row',onmousedown:e=>e.preventDefault(),onclick:()=>teamPick(c)},
    miniAvatar(c),h('b',null,'@'+c.customer),h('small',null,CHANNEL[(c.id.split(':')[0]==='instagram'?'ig':c.id.split(':')[0])]||''))));
  chip.style.display=t.attached?'':'none';
  chip.replaceChildren(...(t.attached?[h('span',{class:'tc'},t.attached.chat?miniAvatar(t.attached.chat):null,'เคสลูกค้า: '+t.attached.customer),
    h('button',{type:'button',class:'x','aria-label':'เอาเคสออก',onclick:()=>{t.attached=null;teamComposer()}},icon('close'))]:[]));
  send.disabled=t.sending||(!ta.value.trim()&&!t.attached);
}
function teamPick(c){
  const t=S.team;if(!t)return;const ta=t.els.ta,at=ta.value.lastIndexOf('@');if(at<0)return;
  ta.value=ta.value.slice(0,at)+'@'+c.customer+' ';
  if(!t.mentions.some(x=>x.conversation===c.id))t.mentions.push({conversation:c.id,name:c.customer});
  ta.focus();teamComposer();
}
function pickTeamCase(){
  const layer=h('div',{class:'overlay viewer filelayer'}),close=()=>layer.remove();
  const box=h('div',{class:'custlist'});
  const q=h('input',{type:'search',placeholder:'ค้นชื่อลูกค้า',oninput:draw});
  function draw(){
    const v=q.value.trim().toLowerCase();
    const list=teamChats().filter(c=>!v||c.customer.toLowerCase().includes(v)).slice(0,60);
    box.replaceChildren(...(list.length?list.map(c=>h('button',{type:'button',class:'row custrowitem',onclick:()=>{if(S.team){S.team.attached={id:c.id,customer:c.customer,chat:c};teamComposer()}close()}},
      miniAvatar(c),h('div',{class:'cmain'},h('b',null,c.customer),h('small',null,(c.messages&&c.messages[0]&&c.messages[0].body||'').slice(0,60))),
      h('div',{class:'cside'},h('small',null,'แนบ')))):[h('div',{class:'empty small'},'ไม่พบแชทลูกค้า')]));
  }
  layer.append(h('div',{class:'pickhead'},h('b',null,'แนบเคสลูกค้า'),closeBtn(close,true)),h('div',{class:'ordersbody full aibody'},q,box));
  document.body.append(layer);draw();
}
function closeTeam(){S.team=null;renderList();poll(true)}
async function updateTeam(first){
  const t=S.team;if(!t||t.busy)return;t.busy=true;
  try{
    const after=t.messages.length?t.messages[t.messages.length-1].id:0;
    const f=await rpc('inbox_team_messages',{p_after:after});
    if(S.team!==t)return;
    const seen=new Set(t.messages.map(m=>m.id));
    const fresh=f.messages.filter(m=>!seen.has(m.id)).sort((a,b)=>a.id-b.id);
    t.lastRead=f.last_read||0;
    // Reactions are fetched only when their revision changed; without one the server has none and the button stays hidden.
    let changed=false;
    if(f.reactions_rev!=null&&f.reactions_rev!==t.rev){const r=await rpc('inbox_team_reactions',{});if(S.team!==t)return;changed=teamReactions(r)}
    if(fresh.length||first||changed){t.messages.push(...fresh);drawTeam(first)}
    const last=t.messages.length?t.messages[t.messages.length-1].id:0;
    if(last>t.lastRead&&!document.hidden){t.lastRead=last;rpc('inbox_team_read',{p_last:last}).then(()=>{S.teamUnread=0}).catch(()=>{})}
  }catch(e){if(S.team===t&&e.status!==401){t.els.note.textContent=e.message;t.els.note.style.display=''}}
  finally{t.busy=false}
}
// Reactions under a team message (migration 128), one per admin, like the Mac app
const TEAM_EMOJI=[['ok','👌','โอเค'],['wait','⏳','รอก่อน'],['agree','👍','ตกลง'],['great','🎉','เยี่ยม'],['done','✅','เสร็จแล้ว']];
// LINE's Moon, Cony and Brown emoji set (migration 129), shown from LINE's server
const LINE_REACT=Array.from({length:211},(_,i)=>'line:'+String(i+1).padStart(3,'0')),REACT_ORDER=[...TEAM_EMOJI.map(x=>x[0]),...LINE_REACT];
const reactPic=k=>k.startsWith('line:')?h('img',{class:'reactimg',alt:'อีโมจิ LINE '+ +k.slice(5),loading:'lazy',referrerpolicy:'no-referrer',src:'https://stickershop.line-scdn.net/sticonshop/v1/sticon/670e0cce840a8236ddd4ee4c/iPhone/'+k.slice(5)+'.png'}):TEAM_EMOJI.find(x=>x[0]===k)[1];
// [key, names] of each known reaction on a message, in the picker's order
const reactUsed=list=>REACT_ORDER.map(k=>[k,list.filter(x=>x.emoji===k).map(x=>x.name)]).filter(x=>x[1].length);
// Keeps the newest: a slow poll must not undo a reaction just made.
function teamReactions(r){
  const t=S.team;if(!t||r.rev<(t.rev||0))return false;
  t.rev=r.rev;t.reactions={};for(const x of r.items)(t.reactions[x.message]=t.reactions[x.message]||[]).push(x);
  return true;
}
function openTeamReact(m){
  const t=S.team;if(!t)return;const list=t.reactions[m.id]||[],mine=(list.find(x=>x.admin===S.session.id)||{}).emoji;
  const close=()=>overlay.remove(),err=h('div',{class:'note err',style:'display:none'});
  const btn=(k,label)=>h('button',{type:'button',class:mine===k?'on':'','aria-pressed':mine===k?'true':'false',onclick:async()=>{
    btns.forEach(b=>b.disabled=true);
    try{const r=await rpc('inbox_team_react',{p_message:m.id,p_emoji:mine===k?null:k});close();if(S.team===t&&teamReactions(r))drawTeam()}
    catch(x){err.textContent=x.message;err.style.display='';btns.forEach(b=>b.disabled=false)}}},label?[h('span',null,reactPic(k)),h('small',null,label)]:reactPic(k));
  const basic=TEAM_EMOJI.map(([k,,label])=>btn(k,label)),line=LINE_REACT.map(k=>btn(k)),btns=[...basic,...line];
  const who=reactUsed(list);
  const overlay=h('div',{class:'overlay',onclick:ev=>{if(ev.target===overlay)close()}},h('div',{class:'sheet'},sheetHead('เลือกอีโมจิ',close),
    who.length?h('div',{class:'reactwho'},who.map(([k,n])=>h('div',null,reactPic(k),' '+n.join(', ')))):null,
    h('div',{class:'reactpick'},basic),err,h('div',{class:'reactline'},line)));
  document.body.append(overlay);
}
function teamChips(m){
  const used=reactUsed(S.team.reactions[m.id]||[]);if(!used.length)return null;
  return h('button',{type:'button',class:'reacts','aria-label':'ดูว่าใครกดอีโมจิ',onclick:()=>openTeamReact(m)},used.map(([k,n])=>h('span',null,reactPic(k),n.length>1?h('small',null,' '+n.length):null)));
}
function drawTeam(toBottom){
  const t=S.team;if(!t)return;const box=t.els.msgs;
  const near=box.scrollHeight-box.scrollTop-box.clientHeight<120;
  const nodes=[];let day=null;
  for(const m of t.messages){
    const ms=m.created*1000,k=dayKey(ms);
    if(k!==day){day=k;nodes.push(h('div',{class:'day'},dayLabel(ms)))}
    const mine=m.author===S.session.id;
    nodes.push(h('div',{class:'msg '+(mine?'out':'in')},
      h('div',{class:'teamline'},h('div',{class:'bubble'},m.conversation?h('button',{type:'button',class:'quote',onclick:()=>{closeTeam();openChat(m.conversation)}},'🗂 เคส: '+(m.customer||'ลูกค้า')):null,mentionBody(m)),
        t.rev!=null?h('button',{type:'button',class:'teammore','aria-label':'เลือกอีโมจิให้ข้อความนี้',onclick:()=>openTeamReact(m)},'🙂'):null),
      teamChips(m),
      h('div',{class:'meta'},mine?null:h('span',{class:'who'},m.author_name),h('span',null,hm(ms)))));
  }
  if(!nodes.length)nodes.push(h('div',{class:'empty'},'ยังไม่มีข้อความ'));
  box.replaceChildren(...nodes);
  if(toBottom||near)box.scrollTop=box.scrollHeight;
}
async function sendTeam(){
  const t=S.team;if(!t||t.sending)return;const body=t.els.ta.value.trim();if(!body&&!t.attached)return;
  const tags=t.mentions.filter(x=>body.includes('@'+x.name));
  t.sending=true;teamComposer();
  try{
    await rpc('inbox_team_send',{p_body:body,p_conversation:t.attached?t.attached.id:null,p_mentions:tags});
    t.els.ta.value='';t.els.ta.style.height='auto';t.mentions=[];t.attached=null;await updateTeam();
    t.els.msgs.scrollTop=t.els.msgs.scrollHeight;
  }catch(e){t.els.note.textContent=e.message;t.els.note.style.display=''}
  finally{t.sending=false;teamComposer()}
}

// ---- notifications (Web Push, roadmap 6-5)
const standalone=()=>window.navigator.standalone===true||matchMedia('(display-mode: standalone)').matches;
const pushSupported=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
function b64uBytes(s){const p=s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4);return Uint8Array.from(atob(p),c=>c.charCodeAt(0))}
async function pushReg(){return navigator.serviceWorker.register('sw.js').then(()=>navigator.serviceWorker.ready)}
async function pushSub(){if(!pushSupported())return null;const reg=await navigator.serviceWorker.getRegistration();return reg?reg.pushManager.getSubscription():null}
async function pushOn(){
  if(await Notification.requestPermission()!=='granted')throw new Error('ยังไม่ได้อนุญาตการแจ้งเตือน ไปที่ ตั้งค่า › Standby.y › การแจ้งเตือน ของ iPhone');
  const reg=await pushReg();
  const {publicKey}=await api('/v1/push/key',{});
  let sub=await reg.pushManager.getSubscription();
  if(sub){const cur=sub.options&&sub.options.applicationServerKey;const want=b64uBytes(publicKey);
    if(!cur||cur.byteLength!==want.length||new Uint8Array(cur).some((v,i)=>v!==want[i])){await sub.unsubscribe();sub=null}}
  if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64uBytes(publicKey)});
  const j=sub.toJSON();
  await rpc('inbox_push_subscribe',{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth});
}
async function pushOff(){
  const sub=await pushSub();if(!sub)return;
  const ep=sub.endpoint;await sub.unsubscribe();
  if(S.session)await rpc('inbox_push_unsubscribe',{p_endpoint:ep}).catch(()=>{});
}
async function openPushSheet(){
  const body=h('div',{class:'text'},'กำลังตรวจสอบ…');
  const actions=h('div',{class:'actions'});
  const overlay=h('div',{class:'overlay',onclick:ev=>{if(ev.target===overlay)overlay.remove()}},h('div',{class:'sheet'},sheetHead('แจ้งเตือนข้อความใหม่',()=>overlay.remove()),body,actions));
  document.body.append(overlay);
  const say=t=>body.textContent=t;
  async function draw(){
    actions.replaceChildren();
    if(!pushSupported()||!standalone()){say('iPhone ต้องเพิ่มเว็บนี้ไว้ที่หน้าจอโฮมก่อน: กดปุ่มแชร์ใน Safari แล้วเลือก "เพิ่มไปที่หน้าจอโฮม" จากนั้นเปิดจากไอคอนบนหน้าจอโฮม (ต้องใช้ iOS 16.4 ขึ้นไป)');return}
    const sub=await pushSub();
    if(sub&&Notification.permission==='granted'){
      say('เปิดแจ้งเตือนบนเครื่องนี้อยู่ จะแจ้งเมื่อลูกค้าส่งข้อความมาในแชทที่ยังว่างหรือเป็นของคุณ (ข้อความแจ้งเตือนไม่แสดงเนื้อหาแชท)');
      const test=h('button',{type:'button',onclick:async()=>{test.disabled=true;say('กำลังส่งแจ้งเตือนทดสอบ…');
        try{const r=await api('/v1/push/test',{});say('ส่งทดสอบแล้ว: '+r.devices+' เครื่อง, ผลจากบริการแจ้งเตือน '+(r.statuses.join(', ')||'-')+' (201 = รับแล้ว) ถ้าไม่เห็นแจ้งเตือนภายในไม่กี่วินาที แจ้งฉันพร้อมตัวเลขนี้')}
        catch(e){say(e.message)}test.disabled=false}},'ส่งแจ้งเตือนทดสอบ');
      const off=h('button',{type:'button',onclick:async()=>{try{await pushOff();draw()}catch(e){say(e.message)}}},'ปิดแจ้งเตือน');
      actions.replaceChildren(off,test);
    }else{
      say('ยังไม่ได้เปิดแจ้งเตือนบนเครื่องนี้');
      const on=h('button',{type:'button',class:'go',onclick:async()=>{on.disabled=true;
        try{await pushOn();draw()}catch(e){say(e.message);on.disabled=false}}},'เปิดแจ้งเตือน');
      actions.replaceChildren(on);
    }
  }
  draw().catch(e=>say(e.message));
}

// ---- start
S.session=loadSession();
if(S.session)startApp();else renderLogin('');
})();
