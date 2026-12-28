import {useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import './style.css';

type User={id:string,role:'CAPTAIN'|'KITCHEN'|'ADMIN'|'CASHIER'|'SHIFT_MANAGER'|'VIEWER',outletId:string,outlet:{name:string},stationId:string};
type Login={token:string,user:User};
type Item={acPaise?:number,portion?:string,category?:string,id:string,name:string,hindi:string,pricePaise:number};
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
type ImportRow={sheet:string,row:number,reference:string,status:string,reason:string};
function MenuImport({token,user}:Login){
 const [file,setFile]=useState<File>();
 const [report,setReport]=useState<ImportRow[]>([]);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const [previewed,setPreviewed]=useState(false);
 async function upload(apply:boolean){
   if(!file||busy||file.size>1048576)return;
   if(apply&&(!previewed||!confirm('Apply reviewed rows to '+user.outlet.name+'? Rows marked review will be skipped.')))return;
   setBusy(true);setMessage('Checking both sheets…');setPreviewed(false);
   try{
     const result=await fetch('/api/v1/imports/menu?apply='+apply,{
       method:'POST',body:file,headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},
       signal:AbortSignal.timeout(20000)
     });
     if(result.status===503)throw Error('Redis is unavailable. Check the import service.');
     if(result.status!==202)throw Error('Check the file and administrator login.');
     const {id}=await result.json();
     for(let i=0;i<60;i++){
       await new Promise(resolve=>setTimeout(resolve,1000));
       const job=await request('imports/menu/'+id,token);
       if(job.state==='failed')throw Error('Import failed. Check the workbook sheets and headings.');
       if(job.state==='completed'){
         setReport(job.report);setPreviewed(!apply);
         setMessage(apply?'Import complete · '+user.outlet.name:'Preview only · No menu changes saved');
         return;
       }
     }
     throw Error('Still processing. Check the job before repeating: '+id);
   }catch(e){setMessage(e instanceof Error?e.message:'Check connection.')}
   finally{setBusy(false)}
 }
 return <section><h2>Menu and operators</h2>
 <label>Excel workbook · up to 1 MB<input type="file" accept=".xlsx" disabled={busy} onChange={e=>{
   const f=e.target.files?.[0];setFile(f);setReport([]);setPreviewed(false);
   setMessage(f&&f.size>1048576?'File exceeds 1 MB':'');
 }}/></label>
 <button disabled={busy||!file||file.size>1048576} onClick={()=>void upload(false)}>Preview</button>{' '}
 <button disabled={busy||!previewed} onClick={()=>void upload(true)}>Apply reviewed rows</button>
 <p role="status">{message}</p>
 {report.length>0&&<><p>{report.length} rows · {report.filter(r=>r.status==='review').length} need review</p>
 {['MENU','BUS_OPERATORS'].map(sheet=><details key={sheet}><summary>{sheet} · {report.filter(row=>row.sheet===sheet).length}</summary>
 {report.filter(row=>row.sheet===sheet).map(row=><p key={row.row} className={row.status==='review'?'warn':''}>
 {row.row} · {row.reference} · <b>{row.status}</b><small>{row.reason}</small></p>)}</details>)}</>}
 </section>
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
 return <><MenuImport token={token} user={user}/><h1>Staff access</h1><p role="status">{notice}</p>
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
 const price=(item:Item)=>table>40?(item.acPaise??item.pricePaise):item.pricePaise;
 const total=menu.reduce((s,i)=>s+(qty[i.id]||0)*price(i),0);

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
 {Array.from({length:60},(_,i)=><option key={i} value={i+1}>{i+1} · {i<40?'खुला / Open':'एसी / AC'}</option>)}</select></label>
 {menu.map(i=>{const n=qty[i.id]||0;
 const change=(delta:number)=>{setQty({...qty,[i.id]:n+delta});setNote('')};
 return <article key={i.id}><div><b>{i.hindi}</b><small>{i.name} {i.portion==='Half'?'आधा / Half':i.portion==='Full'?'पूरा / Full':''} · ₹{price(i)/100}</small></div>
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
 {t.lines.map(i=><h2 key={i.id}>{i.qty} × {i.hindi} {i.portion==='Half'?'आधा':i.portion==='Full'?'पूरा':''} <small>{i.name}</small></h2>)}</section>)}</>
}
createRoot(document.getElementById('root')!).render(<App/>);
