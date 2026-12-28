import {useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import './style.css';

type User={id:string,role:'CAPTAIN'|'KITCHEN'|'ADMIN'|'CASHIER'|'SHIFT_MANAGER'|'VIEWER',outletId:string,outlet:{name:string},stationId:string};
type Login={token:string,user:User};
type Item={id:string,name:string,hindi:string,pricePaise:number};
type Ticket={id:string,createdAt:string,tableNo:number,lines:(Item & {qty:number})[]};
async function request(path:string,token='',data?:unknown) {
  const r=await fetch('/api/v1/'+path,{
    signal:AbortSignal.timeout(15000),method:data?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify(data)
  });
  if(!r.ok)throw Error(String(r.status));
  return r.status===204?null:r.json();
}

function App(){
 const [login,setLogin]=useState<Login|null>(null);
 const [error,setError]=useState('');
 if(!login)return <main className="signin"><form onSubmit={async e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(e.currentTarget));
   setError('');
   try{setLogin(await request('auth/login','',data))}
   catch(e){setError(String(e).includes('429')?'Too many attempts. Wait five minutes.':'Check your staff ID, PIN and connection.')}
 }}>
 <strong>TableTurn</strong><h1>स्टाफ लॉगिन</h1>
 <label>Staff ID<input name="id" required autoComplete="username"/></label>
 <label>PIN<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" required autoComplete="current-password"/></label>
 <button>Sign in · प्रवेश करें</button><p role="alert">{error}</p></form></main>;
 return <main><header><strong>TableTurn</strong><span>{login.user.outlet.name}</span>
 <button onClick={()=>{void request('auth/logout',login.token,{}).catch(()=>{});setLogin(null)}}>Sign out</button></header>
 {login.user.role==='CAPTAIN'?<Captain {...login}/>:
 login.user.role==='KITCHEN'?<Kitchen {...login}/>:
 login.user.role==='ADMIN'?<StaffPanel {...login}/>:<p>Signed in · {login.user.role.replace('_',' ')} · Workspace coming soon</p>}</main>
}
function StaffPanel({token,user}:Login){
 type Member=Pick<User,'role'|'id'|'stationId'>&{active:boolean};
 const [staff,setStaff]=useState<Member[]>([]);
 const [notice,setNotice]=useState('');
 useEffect(()=>{
   request('staff',token).then(setStaff).catch(()=>setNotice('Could not load staff. Sign in again.'));
 },[token]);
 async function disable(id:string){
   if(!confirm('Disable '+id+' at '+user.outlet.name+' and end all their sessions?'))return;
   try{
     await request('staff/'+encodeURIComponent(id)+'/disable',token,{});
     setStaff(list=>list.map(s=>s.id===id?{...s,active:false}:s));
     setNotice(id+' disabled');
   }catch{setNotice('Unable to confirm the change. Sign in again to check.')}
 }
 return <><h1>Staff access</h1><p role="status">{notice}</p>
 {staff.map(s=><article key={s.id}><div><b>{s.id}</b><small>{s.role.replace('_',' ')} {s.stationId}</small></div>
 {!s.active?'Disabled':s.id===user.id?'You':<button onClick={()=>void disable(s.id)}>Disable</button>}
 </article>)}</>;
}
function Captain({user,token}:Login){
 const [menu,setMenu]=useState<Item[]>([]);
 const [qty,setQty]=useState<Record<string,number>>({});
 const [table,setTable]=useState(1);
 const [note,setNote]=useState('');
 type Order={clientId:string,tableNo:number,lines:{itemId:string,qty:number}[]};
 const legacy='tt:pending:'+user.id;
 const prefix='tt:v2:'+JSON.stringify([user.outletId,user.id])+':';
 const [pending,setPending]=useState<Order[]>([]);
 const [busy,setBusy]=useState(false);
 const syncing=useRef(false);
 const active=useRef(false);
 const total=menu.reduce((s,i)=>s+(qty[i.id]||0)*i.pricePaise,0);

 // Separate keys avoid replacing orders written by another tab.
 function readQueue(){
   const keys=Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort();
   if(localStorage.getItem(legacy))keys.unshift(legacy);
   const rows=keys.map(key=>({key,body:JSON.parse(localStorage.getItem(key)!) as Order}));
   if(rows.some(({body})=>!body?.clientId||!Array.isArray(body.lines)))throw Error('Invalid queue');
   setPending(rows.map(row=>row.body));
   return rows;
 }
 async function sync(){
   if(syncing.current||!active.current)return;
   syncing.current=true;
   try{
     while(active.current){
       const [first]=readQueue();
       if(!first||!navigator.onLine)break;
       setBusy(true);
       const {key,body}=first;
       const saved=await request('orders',token,body);
       if(!saved?.id||saved.clientId!==body.clientId||saved.outletId!==user.outletId)
         throw Error('Missing confirmation');
       if(key!==legacy||JSON.parse(localStorage.getItem(key)||'null')?.clientId===body.clientId)
         localStorage.removeItem(key);
       if(active.current)setNote('Table '+saved.tableNo+' · Sent to kitchen · ₹'+saved.totalPaise/100);
     }
   }catch(error){
     if(active.current)setNote(String(error).includes('401')?'Sign in again to send waiting orders.':
       'Could not confirm the oldest order. Check connection and retry. If it persists, contact the manager.');
   }finally{
     syncing.current=false;
     if(active.current)setBusy(false);
   }
 }
 useEffect(()=>{
   active.current=true;
   request('outlets/'+encodeURIComponent(user.outletId)+'/menu',token).then(setMenu)
     .catch(()=>setNote('Menu unavailable. Sign in again.'));
   const retry=()=>void sync();
   retry();
   window.addEventListener('online',retry);
   window.addEventListener('storage',retry);
   const timer=setInterval(retry,15000);
   return ()=>{
     active.current=false;
     clearInterval(timer);
     window.removeEventListener('online',retry);
     window.removeEventListener('storage',retry);
   };
 },[token,prefix]);
 function send(){
   try{
     const body={clientId:crypto.randomUUID(),tableNo:table,
       lines:menu.filter(i=>qty[i.id]).map(i=>({itemId:i.id,qty:qty[i.id]}))};
     const keys=readQueue();
     const last=keys.at(-1)?.key;
     const previous=last?.startsWith(prefix)?Number(last.slice(prefix.length).split(':')[0]):0;
     const stamp=String(Math.max(Date.now(),previous+1)).padStart(16,'0');
     localStorage.setItem(prefix+stamp+':'+body.clientId,JSON.stringify(body));
     setPending([...keys.map(row=>row.body),body]);
     setQty({});
     setNote('');
     void sync();
   }catch{setNote('Order not saved. Check device storage before trying again.')}
 }
 return <><h1>ऑर्डर लें · Take order</h1>
 {pending.length>0&&<div aria-live="polite">
   <strong>प्रतीक्षा में · Waiting ({pending.length})</strong>
   {pending.map(order=><p className="warn" key={order.clientId}>
     Waiting – not sent · Table {order.tableNo} · {order.lines.reduce((sum,l)=>sum+l.qty,0)} items
   </p>)}
   <button disabled={busy} onClick={()=>void sync()}>फिर भेजें · Retry</button>
 </div>}
 <p role="status">{note}</p>
 <fieldset><label>टेबल · Table<select value={table} onChange={e=>setTable(+e.target.value)}>
 {Array.from({length:30},(_,i)=><option key={i}>{i+1}</option>)}</select></label>
 {menu.map(i=>{const n=qty[i.id]||0;
 const change=(delta:number)=>{setQty({...qty,[i.id]:n+delta});setNote('')};
 return <article key={i.id}><div><b>{i.hindi}</b><small>{i.name} · ₹{i.pricePaise/100}</small></div>
 <button aria-label={'Remove '+i.name} disabled={!n} onClick={()=>change(-1)}>−</button>{n}
 <button aria-label={'Add '+i.name} disabled={n>=99} onClick={()=>change(1)}>+</button></article>})}</fieldset>
 <button className="send" disabled={!menu.some(item=>qty[item.id]>0)} onClick={send}>
 रसोई में भेजें · Send to kitchen ₹{total/100}</button></>
}
function Kitchen({user,token}:Login){
 const [tickets,setTickets]=useState<Ticket[]>([]);
 const [live,setLive]=useState(false);
 useEffect(()=>{
   const socket=io({auth:{token}});
   let active=true,seq=0;
   async function refresh(){
     const id=++seq;
     try{
       const list=await request('kitchen/tickets?station='+encodeURIComponent(user.stationId),token);
       if(active&&id===seq){setTickets(list);setLive(socket.connected)}
     }catch{if(active)setLive(false)}
   }
   socket.on('connect',refresh).on('ticketsChanged',refresh).on('disconnect',()=>setLive(false));
   const timer=setInterval(refresh,5000);
   void refresh();
   return ()=>{active=false;clearInterval(timer);socket.disconnect()}
 },[]);
 return <><h1>तंदूर · Tandoor</h1>
 <p className={live?'':'warn'}>{live?'लाइव · Live':'Offline – updates pending'}</p>
 {live&&!tickets.length&&<p>कोई ऑर्डर नहीं · No tickets yet</p>}
 {tickets.map(t=><section key={t.id}><b>टेबल {t.tableNo} · {new Date(t.createdAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})}</b>
 {t.lines.map(i=><h2 key={i.id}>{i.qty} × {i.hindi} <small>{i.name}</small></h2>)}</section>)}</>
}
createRoot(document.getElementById('root')!).render(<App/>);
