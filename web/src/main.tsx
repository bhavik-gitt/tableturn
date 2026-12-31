import {QRCodeSVG} from 'qrcode.react';
import {useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import './style.css';

type User={tableNo?:number,station?:{name:string},id:string,role:'CAPTAIN'|'KITCHEN'|'ADMIN'|'CASHIER'|'SHIFT_MANAGER'|'VIEWER'|'GUEST',outletId:string,outlet:{name:string},stationId:string};
type Login={token:string,user:User};
type Item={soldOut?:boolean,dailyLimit?:number|null,sold?:number,startMinute?:number,endMinute?:number,acPaise?:number,portion?:string,category?:string,id:string,name:string,hindi:string,pricePaise:number};
type Ticket={startedAt?:string,group?:{vehicle:string},id:string,createdAt:string,tableNo:number,lines:(Item & {qty:number})[]};
async function request(path:string,token='',data?:unknown) {
  const r=await fetch('/api/v1/'+path,{
    signal:AbortSignal.timeout(15000),method:data?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify(data)
  });
  if(!r.ok)throw Error(String(r.status));
  return r.status===204?null:r.json();
}

function SoldOut({user,token}:Login){
 const [list,setList]=useState<Item[]>([]);
 const [stale,setStale]=useState(false);
 useEffect(()=>{
   let active=true;
   let timer:number;
   async function check(){
     try{
       const rows=await request('outlets/'+encodeURIComponent(user.outletId)+'/sold-out',token);
       if(active){setList(rows);setStale(false)}
     }catch{if(active)setStale(true)}
     if(active)timer=window.setTimeout(check,1800);
   }
   void check();
   return ()=>{active=false;window.clearTimeout(timer)};
 },[user.outletId,token]);
 if(!list.length&&!stale)return null;
 return <aside aria-live="polite" className="warn">
 {stale&&<p>Stock updates pending</p>}
 {!!list.length&&<><b>खत्म · Sold out</b>
 {list.map(i=><div key={i.id}>{i.hindi} · {i.name} {i.portion==='Regular'?'':i.portion}</div>)}</>}
 </aside>
}
function App(){
 const [login,setLogin]=useState<Login|null>(null);
 const [error,setError]=useState('');
 useEffect(()=>{
   const token=new URLSearchParams(location.hash.slice(1)).get('table');
   if(token)request('table',token).then(user=>setLogin({user,token})).catch(()=>setError('This table QR has expired. Ask staff for a new one.'));
 },[]);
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
 <button onClick={()=>{if(login.user.role==='GUEST')location.hash='';else void request('auth/logout',login.token,{}).catch(()=>{});setLogin(null)}}>Sign out</button></header>
 {login.user.role!=='VIEWER'&&<SoldOut {...login}/>}
 {["SHIFT_MANAGER","CASHIER"].includes(login.user.role)&&<BusDesk {...login}/>}
 {login.user.role==="SHIFT_MANAGER"&&<CancelDesk {...login}/>}
 {login.user.role==="CASHIER"&&<Checkout {...login}/>}
 {["ADMIN","SHIFT_MANAGER","VIEWER"].includes(login.user.role)&&<Reports {...login}/>}
 {["ADMIN","CAPTAIN","SHIFT_MANAGER","KITCHEN"].includes(login.user.role)&&<Bookings {...login}/>}
 {['ADMIN','SHIFT_MANAGER'].includes(login.user.role)&&<OutletControls {...login}/>}
 {['CAPTAIN','CASHIER','GUEST','SHIFT_MANAGER'].includes(login.user.role)?<Captain {...login}/>:
 login.user.role==='KITCHEN'?<Kitchen {...login}/>:
 login.user.role==='ADMIN'?<StaffPanel {...login}/>:null}</main>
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
function OutletControls({user,token}:Login){
 const [items,setItems]=useState<Item[]>([]);
 const [table,setTable]=useState(1);
 const [qr,setQr]=useState('');
 const [message,setMessage]=useState('');
 const path='outlets/'+encodeURIComponent(user.outletId);
 async function refresh(){
   try{setItems(await request(path+'/menu?manage=true',token))}
   catch{setMessage('Cannot load outlet stock.')}
 }
 useEffect(()=>{void refresh()},[token]);
 const time=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 const minute=(value:string)=>{const [h,m]=value.split(':').map(Number);return h*60+m};
 return <details><summary>Stock, serving hours and table QR</summary>
 <section><label>Table number<input type="number" min="1" max="60" value={table} onChange={e=>{setQr('');setTable(+e.target.value)}}/></label>
 <button onClick={async()=>{
   try{
     const link=await request(path+'/table-links',token,{tableNo:table});
     setQr(location.origin+'/#table='+link.token);
   }catch{setMessage('Could not create a table link.')}
 }}>Create QR for table {table}</button>
 <p>Valid for 8 hours. Creating another QR replaces the previous one for this table.</p>
 {qr&&<><QRCodeSVG value={qr} size={210} marginSize={4}/><p><a href={qr} target="_blank" rel="noreferrer">Open table menu</a></p></>}</section>
 <p role="status">{message}</p>
 <button onClick={()=>void refresh()}>Refresh stock</button>
 {items.map(item=><form key={item.id} onSubmit={async e=>{
   e.preventDefault();
   const form=new FormData(e.currentTarget);
   const limit=form.get('limit');
   try{
     await request(path+'/stock/'+encodeURIComponent(item.id),token,{
       soldOut:form.has('stop'),dailyLimit:limit===''?null:Number(limit),
       startMinute:minute(String(form.get('from'))),endMinute:minute(String(form.get('until')))||1440
     });
     setMessage('Saved · '+item.name);await refresh();
   }catch{setMessage('Check limit and time range. Changes could not be confirmed.')}
 }}>
 <b>{item.name} · {item.portion} · {item.sold} sold</b>
 <label><input style={{width:24,minWidth:24,minHeight:24,display:'inline',verticalAlign:'middle'}} type="checkbox" name="stop" defaultChecked={item.soldOut}/> Sold out</label>
 <label>Daily limit (blank for unlimited)<input name="limit" type="number" min="0" max="100000" defaultValue={item.dailyLimit??''}/></label>
 <label>Start IST<input type="time" name="from" required defaultValue={time(item.startMinute??0)}/></label>
 <label>End IST<input type="time" name="until" required defaultValue={time((item.endMinute??1440)%1440)}/></label>
 <button>Save availability</button></form>)}
 </details>
}
function Captain({user,token}:Login){
 const [seats,setSeats]=useState<{no:number,id:string,vehicle?:string}[]>([]);

 const [menu,setMenu]=useState<Item[]>([]);
 const [qty,setQty]=useState<Record<string,number>>({});
 const [table,setTable]=useState(user.tableNo??1);
 const group=seats.find(s=>s.no===table);
 const label=({CAPTAIN:'Captain',CASHIER:'Counter',GUEST:'Table QR',SHIFT_MANAGER:'Order desk'} as Record<string,string>)[user.role];
 const [note,setNote]=useState('');
 type Order={clientId:string,tableNo:number,lines:{itemId:string,qty:number,name?:string}[]};
 const legacy=user.role==='CAPTAIN'?'tt:pending:'+user.id:'tt:no-legacy';
 const prefix='tt:v2:'+JSON.stringify([user.outletId,user.id])+':';
 const [pending,setPending]=useState<Order[]>([]);
 const [rejected,setRejected]=useState('');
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
       let saved;
       try{saved=await request('orders',token,body)}
       catch(e){if(/409|404/.test(String(e)))setRejected(body.clientId);throw e}
       setRejected('');
       if(!saved?.id||saved.clientId!==body.clientId||saved.outletId!==user.outletId)
         throw Error('Missing confirmation');
       if(key!==legacy||JSON.parse(localStorage.getItem(key)||'null')?.clientId===body.clientId)
         localStorage.removeItem(key);
       if(active.current)setNote(saved.status==='CANCELLED'?'This order was already cancelled.':'Table '+saved.tableNo+' · Sent to kitchen · ₹'+saved.totalPaise/100);
     }
   }catch(error){
     if(active.current&&/409|404/.test(String(error))){
       setNote('Order not accepted. Check the bus assignment and stock or contact staff before removing it.');
       return;
     }
     if(active.current)setNote(String(error).includes('401')?'Sign in again to send waiting orders.':
       'Could not confirm the oldest order. Check connection and retry. If it persists, contact the manager.');
   }finally{
     syncing.current=false;
     if(active.current)setBusy(false);
   }
 }
 useEffect(()=>{
   active.current=true;
   async function updateMenu(){
     try{
       const current:Item[]=await request('outlets/'+encodeURIComponent(user.outletId)+'/menu',token);
       if(!active.current)return;
       setMenu(current);
       const assignments=await request('outlets/'+encodeURIComponent(user.outletId)+'/groups/tables',token);
       if(!active.current)return;
       setSeats(assignments);
       setQty(old=>Object.fromEntries(Object.entries(old).filter(([id])=>current.some(i=>i.id===id))));
     }catch{if(active.current&&!navigator.onLine)setNote('Offline · Orders will wait on this device.')}
   }
   void updateMenu();
   const reload=setInterval(updateMenu,5000);
   const retry=()=>void sync();
   retry();
   window.addEventListener('online',retry);
   window.addEventListener('storage',retry);
   const timer=setInterval(retry,15000);
   return ()=>{
     clearInterval(reload);active.current=false;
     clearInterval(timer);
     window.removeEventListener('online',retry);
     window.removeEventListener('storage',retry);
   };
 },[token,prefix]);
 function send(){
   try{
     const body={clientId:crypto.randomUUID(),tableNo:table,groupId:group?.id??null,
       lines:menu.filter(i=>qty[i.id]).map(i=>({itemId:i.id,qty:qty[i.id],name:i.name}))};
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
 return <><h1>ऑर्डर लें · Take order</h1><small>{label}</small>
 {pending.length>0&&<div aria-live="polite">
   <strong>प्रतीक्षा में · Waiting ({pending.length})</strong>
   <p>Tell the kitchen about urgent orders and confirm them again when the tablet reconnects.</p>
   {pending.map(order=><p className="warn" key={order.clientId}>
     Waiting – not sent · Table {order.tableNo} · {order.lines.reduce((sum,l)=>sum+l.qty,0)} items
     <br/>{order.lines.map(l=>l.qty+' × '+(l.name||l.itemId)).join(' · ')}
   </p>)}
   {pending[0].clientId===rejected&&<button disabled={busy} onClick={()=>{
     const first=readQueue()[0];
     if(first?.body.clientId===rejected&&confirm('Remove this rejected order from the device?')){
       localStorage.removeItem(first.key);setRejected('');setNote('');void sync();
     }
   }}>Remove rejected order</button>}
   <button disabled={busy} onClick={()=>void sync()}>फिर भेजें · Retry</button>
 </div>}
 <p role="status">{note}</p>
 <fieldset><label>टेबल · Table<select disabled={user.role==='GUEST'} value={table} onChange={e=>setTable(+e.target.value)}>
 {Array.from({length:60},(_,i)=><option key={i} value={i+1}>{i+1} · {i<40?'खुला / Open':'एसी / AC'}</option>)}</select></label>
 {group&&<p className="warn">बस · Bus group {group.vehicle}</p>}
 {menu.map(i=>{const n=qty[i.id]||0;
 const change=(delta:number)=>{setQty({...qty,[i.id]:n+delta});setNote('')};
 return <article key={i.id}><div><b>{i.hindi}</b><small>{i.name} {i.portion==='Half'?'आधा / Half':i.portion==='Full'?'पूरा / Full':''} · ₹{price(i)/100}</small></div>
 <button aria-label={'Remove '+i.name} disabled={!n} onClick={()=>change(-1)}>−</button>{n}
 <button aria-label={'Add '+i.name} disabled={n>=99} onClick={()=>change(1)}>+</button></article>})}</fieldset>
 <button className="send" disabled={!menu.some(item=>qty[item.id]>0)} onClick={send}>
 रसोई में भेजें · Send to kitchen ₹{total/100}</button></>
}
function Kitchen({user,token}:Login){
 const station=user.station?.name||'Kitchen';
 const tandoor=station.trim().toLowerCase()==='tandoor';
 const [problem,setProblem]=useState('');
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
 const breads=new Map<string,number>();
 if(tandoor)for(const t of tickets)for(const i of t.lines){
   if(!['tandoor','paratha','bread'].includes(i.category?.toLowerCase()||'')&&!/naan|roti|kulcha|paratha/i.test(i.name))continue;
   const key=i.hindi+' · '+i.name;
   breads.set(key,(breads.get(key)||0)+i.qty);
 }
 const hindi:Record<string,string>={tandoor:'तंदूर',main:'मुख्य रसोई',chai:'चाय',halwai:'हलवाई'};
 return <><h1>{hindi[station.toLowerCase()]||'रसोई'} · {station}</h1>
 {problem&&<p role="alert">{problem}</p>}
 {breads.size>0&&<section><strong>कुल · Bread totals</strong>{[...breads].map(([name,count])=><h2 key={name}>{count} × {name}</h2>)}</section>}
 <p className={live?'':'warn'}>{live?'लाइव · Live':'Offline – updates pending'}</p>
 {live&&!tickets.length&&<p>कोई ऑर्डर नहीं · No tickets yet</p>}
 {tickets.map(t=><section key={t.id}><b>{t.group&&<span className="warn">बस · {t.group.vehicle} </span>} टेबल {t.tableNo} · {new Date(t.createdAt).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata'})}</b>
 {t.lines.map(i=><h2 key={i.id}>{i.qty} × {i.hindi} {i.portion==='Half'?'आधा':i.portion==='Full'?'पूरा':''} <small>{i.name}</small></h2>)}
 {t.startedAt?<p>बन रहा है · Cooking</p>:<button disabled={!live} onClick={async()=>{
   try{await request('kitchen/tickets/'+encodeURIComponent(t.id)+'/start',token,{});setProblem('')}
   catch{setProblem('Could not confirm start. Check the ticket.')}
 }}>शुरू · Start cooking</button>}{' '}
 <button disabled={!live} onClick={async()=>{
   try{await request('kitchen/tickets/'+encodeURIComponent(t.id)+'/ready',token,{});
     setTickets(rows=>rows.filter(x=>x.id!==t.id));setProblem('');
   }catch{setProblem('Could not confirm ready. Check connection.')}
 }}>तैयार · Ready</button>
 </section>)}</>
}
createRoot(document.getElementById('root')!).render(<App/>);

type Booking={clientId:string,operator:string,bus:string,passengers:number,meals:number,eta:string};
type Forecast=Booking & {revision:number};
function Bookings({user,token}:Login){
 const kitchen=user.role==='KITCHEN';
 const path='outlets/'+encodeURIComponent(user.outletId)+'/bookings';
 const prefix='tt:booking:'+JSON.stringify([user.outletId,user.id])+':';
 const [rows,setRows]=useState<Forecast[]>([]);
 const [waiting,setWaiting]=useState<Booking[]>([]);
 const [offline,setOffline]=useState(!navigator.onLine);
 const [now,setNow]=useState(Date.now());
 const [notice,setNotice]=useState('');
 const [issue,setIssue]=useState('');
 const trigger=useRef(()=>{});
 useEffect(()=>{
   let active=true,busy=false,again=false;
   function queue(){
     if(kitchen)return [];
     const list=Object.keys(localStorage).filter(k=>k.startsWith(prefix)).sort().map(key=>({
       key,body:JSON.parse(localStorage.getItem(key)!) as Booking
     }));
     if(active)setWaiting(list.map(x=>x.body));
     return list;
   }
   async function sync(){
     if(!active)return;
     if(busy){again=true;return}
     busy=true;
     try{
       const pending=queue();
       if(!navigator.onLine){setOffline(true);return}
       if(!pending.length)setIssue('');
       for(const {key,body} of pending){
         if(!active)return;
         try{await request(path,token,body)}
         catch(err){
           if(!active)return;
           if(/400|409/.test(String(err))){setIssue('Check booking '+body.bus+' with a manager. Sync paused to prevent duplicates.');break}
           throw err;
         }
         localStorage.removeItem(key);
         queue();
       }
       if(!active)return;
       const result=await request(path,token);
       if(active){setRows(result.rows);setNow(result.now);setOffline(!navigator.onLine)}
     }catch(err){
       if(active){setOffline(true);if(String(err).includes('401'))setIssue('Sign in again to resume updates.')}
     }finally{
       busy=false;
       if(again&&active){again=false;void sync()}
     }
   }
   const disconnected=()=>setOffline(true);
   trigger.current=()=>void sync();
   const timer=setInterval(sync,5000);
   window.addEventListener('offline',disconnected);
   window.addEventListener('online',sync);
   window.addEventListener('storage',sync);
   void sync();
   return ()=>{active=false;clearInterval(timer);window.removeEventListener('offline',disconnected);
     window.removeEventListener('online',sync);window.removeEventListener('storage',sync)};
 },[prefix,token,path,kitchen]);
 async function change(row:Forecast,status:string,eta?:string){
   if(status!=='EXPECTED'&&!confirm((status==='ARRIVED'?'Confirm arrival of ':'Cancel booking for ')+row.bus+'?'))return;
   try{
     await request(path+'/'+row.clientId,token,{revision:row.revision,status,eta});
     setNotice(status==='ARRIVED'?'Arrival confirmed. Enter the order separately.':status==='CANCELLED'?'Booking cancelled.':'Arrival time updated.');
   }catch{setNotice('Update unconfirmed. Check the latest bookings before retrying.')}
   trigger.current();
 }
 const display=(b:Booking)=><><b>{b.bus} · {b.operator}</b>
 <p>{new Date(b.eta).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})} IST · {b.passengers} passengers · <b>{b.meals} meals</b></p></>;
 const board=<>{offline&&<p role="alert" className="warn">Offline – updates pending</p>}
 {issue&&<p role="alert">{issue}</p>}
 {rows.map(row=><section key={row.clientId}>{display(row)}
 {Date.parse(row.eta)<now&&<p className="warn">Overdue · Awaiting arrival</p>}
 {!kitchen&&<><button disabled={offline} onClick={()=>void change(row,'ARRIVED')}>Confirm arrival</button>{' '}
 <button disabled={offline} onClick={()=>void change(row,'CANCELLED')}>Cancel booking</button>
 <details><summary>Change arrival time</summary><form onSubmit={e=>{
   e.preventDefault();const eta=new Date(new FormData(e.currentTarget).get('time')+'+05:30');
   if(!(eta.getTime()>Date.now()))return setNotice('Choose a future arrival time.');
   void change(row,'EXPECTED',eta.toISOString());
 }}><label>New arrival IST<input type="datetime-local" name="time" required/></label>
 <button disabled={offline}>Update time</button></form></details></>}
 </section>)}</>;
 if(kitchen)return <div><h2>Bus arrivals · Next 60 min</h2>{board}</div>;
 return <><strong>Bus bookings · {waiting.length} waiting</strong>
 {waiting.length>0&&<div className="warn">Tell the kitchen about urgent bookings in person.
 {waiting.map(b=><div key={b.clientId}><b>Waiting – not sent</b><br/>{display(b)}</div>)}
 <button onClick={()=>trigger.current()}>Retry bookings</button></div>}
 <details><summary>Pre-book a bus · {rows.length} expected</summary>
 <form onSubmit={e=>{
   e.preventDefault();
   const f=new FormData(e.currentTarget),operator=String(f.get('operator')).trim(),bus=String(f.get('bus')).trim();
   const eta=new Date(f.get('eta')+'+05:30');
   if(!operator||!bus||!(eta.getTime()>Date.now()))return setNotice('Enter operator, bus and a future arrival time.');
   try{
     const body={operator,bus,passengers:Number(f.get('passengers')),meals:Number(f.get('meals')),eta:eta.toISOString(),clientId:crypto.randomUUID()};
     localStorage.setItem(prefix+Date.now()+':'+body.clientId,JSON.stringify(body));
     setWaiting(old=>[...old,body]);e.currentTarget.reset();setNotice('Saved on this tablet. Check waiting count before leaving.');trigger.current();
   }catch{setNotice('Could not save. Check device storage and try again.')}
 }}>
 <p>Outlet · {user.outlet.name}</p>
 <label>Operator<input name="operator" maxLength={100} required/></label>
 <label>Bus number<input name="bus" maxLength={32} required/></label>
 <label>Passengers<input name="passengers" type="number" min="1" max="9999" required/></label>
 <label>Meal quantity<input name="meals" type="number" min="1" max="9999" required/></label>
 <label>Expected arrival IST<input type="datetime-local" name="eta" required/></label>
 <button>Save booking</button></form>
 <p role="status">{notice}</p>{board}</details></>
}

const money=(paise:number)=>'₹'+(paise/100).toFixed(2);
const ist=(iso:string)=>new Date(iso).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
type Round={tableNo?:number,id:string,lines:(Item & {qty:number})[],totalPaise:number,status:string};
type Receipt={group?:Bus,id:string,createdAt:string,payment:string,totalPaise:number,snapshot:Round[],reversal?:{reason:string,createdAt:string}};
function Lines({round}: {round:Round}){
 return <>{round.lines.map((line,i)=><p key={i}>{line.qty} × {line.name} {line.portion} · {money(line.pricePaise*line.qty)}</p>)}</>
}
function Checkout({user,token}:Login){
 const [table,setTable]=useState(1);
 const [data,setData]=useState<{rounds:Round[],history:Receipt[]}>();
 const [busy,setBusy]=useState(false);
 const [note,setNote]=useState('');
 const [mode,setMode]=useState('');
 const path='outlets/'+encodeURIComponent(user.outletId)+'/bills';
 const rounds=data?.rounds||[];
 const total=rounds.reduce((sum,r)=>sum+r.totalPaise,0);
 async function refresh(action?:()=>Promise<unknown>){
   setBusy(true);setNote('');
   try{
     if(action)await action();
     setData(await request(path+'?tableNo='+table,token));
     setMode('');
     if(action)setNote('Updated. Check the table and bill history below.');
   }catch{
     setData(undefined);setNote('Unable to confirm. Reload the table and check bill history before retrying.');
   }finally{setBusy(false)}
 }
 return <details><summary>Table checkout · बिल</summary>
 <section><label>Billing table<select disabled={busy} value={table} onChange={e=>{
 setTable(Number(e.target.value));setNote('');setData(undefined);setMode('');
 }}>{Array.from({length:60},(_,i)=><option key={i} value={i+1}>Table {i+1}</option>)}</select></label>
 <button disabled={busy} onClick={()=>void refresh()}>Load table</button>
 <p role="status">{note}</p>
 {data&&<><h2>Table {table} · {money(total)}</h2>
 {!rounds.length&&<p>No open orders</p>}
 {rounds.map(r=><section key={r.id}><b>{r.status}</b><Lines round={r}/>
 {r.status==='READY'&&<button disabled={busy} onClick={()=>void refresh(()=>request('orders/'+r.id+'/status',token,{status:'SERVED'}))}>Mark served</button>}</section>)}
 {rounds.length>0&&(rounds.every(r=>r.status==='SERVED')?<><label>Payment already collected by
 <select disabled={busy} value={mode} onChange={e=>setMode(e.target.value)}>
 <option value="">Choose payment mode</option><option>CASH</option><option>UPI</option><option>CARD</option></select></label>
 <small>Records the method only. Prices include GST.</small>
 <button disabled={busy||!mode} onClick={()=>{
   if(confirm('Issue table '+table+' bill for '+money(total)+' via '+mode+'?'))void refresh(()=>request(path,token,{
    tableNo:table,clientId:crypto.randomUUID(),payment:mode,tickets:rounds.map(r=>r.id)
   }));
 }}>Issue bill · {money(total)}</button></>:<p className="warn">Wait for all rounds to be served and reload the table.</p>)}
 <h3>Recent bills · Table {table}</h3>
 {data.history.map(b=><section key={b.id} style={{overflowWrap:'anywhere'}}>
 <b>{b.payment} · {money(b.totalPaise)}</b><small>{ist(b.createdAt)} IST · {b.id}</small>
 {b.group?<BusCopy outlet={user.outlet.name} bill={b} group={b.group}/>:b.snapshot.map(r=><Lines key={r.id} round={r}/>)}
 {b.reversal?<p className="warn">Reversed · {ist(b.reversal.createdAt)} IST · {b.reversal.reason}</p>:
 <details><summary>Reverse bill</summary><form onSubmit={e=>{
   e.preventDefault();const reason=String(new FormData(e.currentTarget).get('reason')).trim();
   if(reason&&confirm('Record reversal for '+money(b.totalPaise)+'? No refund is processed here.'))
     void refresh(()=>request(path+'/'+b.id+'/reverse',token,{reason}));
 }}><label>Reason<input name="reason" required maxLength={300}/></label>
 <button disabled={busy}>Record reversal</button></form></details>}</section>)}</>}
 </section></details>
}
type Summary={gross:number,reversed:number,net:number,payments:Record<string,number>};
type Report={date:string,shift:string,totals:Summary,outlets:(Summary & {name:string,id:string})[],
 entries:{group?:{vehicle:string},id:string,outletId:string,createdAt:string,tableNo:number,payment:string,kind:string,totalPaise:number,reason?:string}[]};
function Totals({name,s}:{name:string,s:Summary}){
 return <section><b>{name} · Net {money(s.net)}</b>
 <p>Sales {money(s.gross)} · Reversals {money(s.reversed)}</p>
 <small>{Object.entries(s.payments).map(([k,v])=>k+' '+money(v)).join(' · ')}</small></section>
}
function Reports({user,token}:Login){
 const [report,setReport]=useState<Report>();
 const [error,setError]=useState('');
 const [busy,setBusy]=useState(false);
 return <details open={user.role==='VIEWER'}><summary>Shift and day summaries</summary>
 <form onSubmit={async e=>{
  e.preventDefault();const params=new URLSearchParams();
  new FormData(e.currentTarget).forEach((v,k)=>params.set(k,String(v)));
  setBusy(true);setError('');setReport(undefined);
  try{setReport(await request('reports/day?'+params,token))}
  catch(e){setError(String(e).includes('409')?'Select a completed shift or day.':'Unable to load the summary.')}
  finally{setBusy(false)}
 }} onChange={()=>setReport(undefined)}>
 <fieldset disabled={busy}><label>Business date · IST<input type="date" name="date" required/></label>
 <label>Period<select name="shift"><option value="day">Full day · 06:00 to next 06:00</option>
 <option value="06">06:00 – 14:00</option><option value="14">14:00 – 22:00</option>
 <option value="22">22:00 – next 06:00</option></select></label>
 <label>Outlet<select name="outletId"><option value={user.outletId}>{user.outlet.name}</option>
 {user.role!=='SHIFT_MANAGER'&&<option value="all">All outlets</option>}</select></label>
 <button>Show summary</button></fieldset></form>
 {error&&<p role="alert">{error}</p>}
 {report&&<><h2>{report.date} · {report.shift==='day'?'Full day':report.shift+':00 shift'} IST</h2>
 {report.outlets.length>1&&<Totals name="Group" s={report.totals}/>}
 {report.outlets.map(o=><Totals name={o.name} s={o} key={o.id}/>)}
 <h3>Bill entries · {report.entries.length}</h3>
 {report.entries.map(e=><section style={{overflowWrap:'anywhere'}} key={e.id+e.kind}>
 <b>{e.kind} · {money(e.totalPaise)} · {e.payment}</b>
 <p>{report.outlets.find(o=>o.id===e.outletId)?.name} · {e.group?'Bus '+e.group.vehicle:'Table '+e.tableNo}</p>
 <small>{ist(e.createdAt)} IST · {e.id}</small>{e.reason&&<p>{e.reason}</p>}</section>)}</>}
 </details>
}

type Bus={preview?:{hold:string}|{drivers:number,cleaners:number,mealsPaise:number,extrasPaise:number,totalPaise:number,extras:{name:string,qty:number,pricePaise:number}[]},id:string,operator:string,vehicle:string,passengers:number,drivers:number,cleaners:number,
 deal:string,terms:string,tables:number[],minutes:number,standard:boolean,tickets:Round[]};
type Operator={name:string,key:string,deal:string,payment:string};
function BusDesk({user,token}:Login){
 const manager=user.role==='SHIFT_MANAGER';
 const path='outlets/'+encodeURIComponent(user.outletId)+'/groups';
 const [rows,setRows]=useState<Bus[]>([]);
 const [operators,setOperators]=useState<Operator[]>([]);
 const [stale,setStale]=useState(true);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 const seq=useRef(0);
 async function refresh(){
   const n=++seq.current;
   try{
     const result=await request(path,token);
     if(seq.current===n){setRows(result.rows);setOperators(result.operators);setStale(false)}
   }catch{if(seq.current===n)setStale(true)}
 }
 useEffect(()=>{
   void refresh();const interval=setInterval(refresh,5000);
   return ()=>{seq.current++;clearInterval(interval)};
 },[path,token]);
 async function act(url:string,data:unknown,success:string,form?:HTMLFormElement){
   setBusy(true);setMessage('');
   try{await request(url,token,data);form?.reset();setMessage(success)}
   catch{setMessage('Could not confirm. Check active buses, open orders and table numbers before retrying.')}
   await refresh();setBusy(false);
 }
 const parse=(value:FormDataEntryValue|null)=>String(value).trim().split(/[,\s]+/).map(Number);
 const disabled=stale||busy;
 return <details><summary>Bus groups · {rows.length} active {rows.some(g=>g.minutes>=20)?'· 20 min warning':''}</summary>
 {stale&&<p className="warn">Bus updates pending · Check connection</p>}
 <button onClick={()=>void refresh()}>Refresh buses</button>
 <p role="status">{message}</p>
 {manager&&(operators.length?<details><summary>Open a bus group</summary>
 <form onSubmit={e=>{
   e.preventDefault();const f=new FormData(e.currentTarget);
   void act(path,{key:f.get('operator'),vehicle:f.get('vehicle'),passengers:Number(f.get('pax')),
    drivers:Number(f.get('drivers')),cleaners:Number(f.get('cleaners')),tables:parse(f.get('tables'))},'Bus group opened.',e.currentTarget);
 }}>
 <label>Bus operator<select name="operator" required defaultValue=""><option value="">Choose operator</option>
 {operators.map(o=><option key={o.key} value={o.key}>{o.name} · {o.deal} · {o.payment}</option>)}</select></label>
 <p className="warn">Only cash groups on the standard menu rate can be billed here. Other deals stay on hold.</p>
 <label>Vehicle number<input name="vehicle" required maxLength={32}/></label>
 <label>Passenger count<input name="pax" type="number" min="1" max="9999" required/></label>
 <label>Drivers<input name="drivers" type="number" min="0" max="9999" required/></label>
 <label>Cleaners<input name="cleaners" type="number" min="0" max="9999" required/></label>
 <label>Table numbers, separated by commas<input name="tables" placeholder="12, 13, 14" required/></label>
 <button disabled={disabled}>Open group</button></form></details>:<p>Import operators before opening a bus group.</p>)}
 {rows.map(g=><section key={g.id}>
 <strong>{g.vehicle} · {g.operator}</strong>
 <p className={g.minutes>=20?'warn':''}>{g.minutes} min since arrival {g.minutes>=20?'· Check departure':''}</p>
 <p>{g.passengers} passengers · {g.drivers} drivers · {g.cleaners} cleaners</p>
 <b>Tables {g.tables.join(', ')}</b><p>{g.deal} · {g.terms}</p>
 {!g.standard&&<p className="warn">Billing on hold · Confirm deal and settlement rules</p>}
 {g.preview&&!stale&&('hold' in g.preview?<p>{g.preview.hold}</p>:
 <section aria-label="Monthly deal preview">
 <strong>Monthly estimate · No payment recorded</strong>
 <p>{g.passengers} × Dhaba Thali at ₹180 · {money(g.preview.mealsPaise)}</p>
 <p>Driver meals × {g.preview.drivers} · ₹0</p>
 <p>Cleaner meals × {g.preview.cleaners} · ₹0</p>
 <b>Extras at menu rates · {money(g.preview.extrasPaise)}</b>
 {g.preview.extras.map((line,i)=><p key={i}>{line.qty} × {line.name} at {money(line.pricePaise)}</p>)}
 <strong>Including all extras · {money(g.preview.totalPaise)}</strong>
 <p>Passenger payments are not deducted. Confirm who pays for extras before settlement.</p>
 </section>)}
 {manager&&<><form onSubmit={e=>{
   e.preventDefault();void act(path+'/'+g.id+'/tables',{tables:parse(new FormData(e.currentTarget).get('extra'))},'Tables added.',e.currentTarget);
 }}><label>Additional tables<input name="extra" required/></label><button disabled={disabled}>Add tables</button></form>
 {!g.tickets.length&&<button disabled={disabled} onClick={()=>{
    if(confirm('Release all tables for '+g.vehicle+'?'))void act(path+'/'+g.id+'/tables',{cancelEmpty:true},'Empty group cancelled.');
 }}>Cancel empty group</button>}</>}
 {g.tickets.map(r=><section key={r.id}><b>Table {r.tableNo} · {r.status}</b><Lines round={r}/>
 {r.status==='READY'&&<button disabled={disabled} onClick={()=>void act('orders/'+r.id+'/status',{status:'SERVED'},'Round served.')}>Mark served</button>}
 </section>)}
 {!manager&&g.standard&&g.tickets.length>0&&<button disabled={disabled||g.tickets.some(r=>r.status!=='SERVED')} onClick={()=>{
   if(confirm('Confirm cash collected for '+g.vehicle+' and issue one bill?'))void act('outlets/'+encodeURIComponent(user.outletId)+'/bills',
    {groupId:g.id,tableNo:g.tables[0],payment:'CASH',clientId:crypto.randomUUID(),tickets:g.tickets.map(t=>t.id)},
    'Bill issued. Load table '+g.tables[0]+' in Table checkout to print both copies.');
 }}>Record cash · {money(g.tickets.reduce((n,t)=>n+t.totalPaise,0))}</button>}
 </section>)}</details>
}
function BusCopy({outlet,bill,group:g}:{outlet:string,bill:Receipt,group:Bus}){
 return <><b>Bus {g.vehicle} · {g.operator}</b>
 {bill.snapshot.map(r=><div key={r.id}>Table {r.tableNo}<Lines round={r}/></div>)}
 {!bill.reversal&&<button onClick={e=>{
   const target=e.currentTarget.nextElementSibling!.cloneNode(true) as HTMLElement;
   target.classList.add('printing');document.body.append(target);
   try{window.print()}finally{target.remove()}
 }}>Print both copies</button>}
 <div className="copies">
 <style>{'.copies{display:none}@media print{body:has(.printing)>:not(.printing){display:none!important}.printing{display:block!important;background:white;color:black}.printing div+div{break-before:page}}'}</style>
 {['Conductor','Outlet'].map(label=><div key={label}><h2>{outlet} · {label} copy</h2>
 <p>{ist(bill.createdAt)} IST · {bill.id}</p>
 <p>{g.operator} · {g.vehicle} · {g.passengers} passengers</p>
 <p>{g.drivers} drivers · {g.cleaners} cleaners · {g.deal} · No complimentary meals</p>
 {bill.snapshot.map(r=><section key={r.id}>Table {r.tableNo}<Lines round={r}/></section>)}
 <b>Total · {money(bill.totalPaise)} · {bill.payment}</b>
 <p>Conductor signature ____________________</p></div>)}</div></>
}

type Approval={id:string,managerId:string,createdAt:string,reason:string,note:string,amountPaise:number,
 qty:number,itemId:string,ticket:{originalLines:Item[]},restored:boolean};
type CancelData={orders:(Ticket & {status:string})[],history:Approval[]};
function CancelDesk({user,token}:Login){
 const [table,setTable]=useState(1);
 const [data,setData]=useState<CancelData>();
 const [message,setMessage]=useState('');
 const [busy,setBusy]=useState(false);
 async function load(){
   setBusy(true);setMessage('');
   try{
     setData(await request('outlets/'+encodeURIComponent(user.outletId)+'/cancellations?tableNo='+table,token));
   }catch{setData(undefined);setMessage('Check your connection and reload before approving.')}
   finally{setBusy(false)}
 }
 async function approve(order:Ticket,line:Item & {qty:number},form:HTMLFormElement){
   const f=new FormData(form);
   const reason=String(f.get('reason')),note=String(f.get('note')).trim(),qty=Number(f.get('qty'));
   if(reason==='Other'&&!note){setMessage('Enter a note for Other.');return}
   if(!confirm('Cancel '+qty+' × '+line.name+' at table '+table+'? Confirm with the kitchen.'))return;
   setBusy(true);setMessage('');
   try{
     const record=await request('orders/'+order.id+'/cancel',token,{
       clientId:crypto.randomUUID(),itemId:line.id,expectedQty:line.qty,qty,reason,note,unused:f.has('unused')
     });
     setData(undefined);
     setMessage('Cancellation recorded. '+(record.restored?'Stock restored.':'Stock unchanged.')+' Reload to review.');
   }catch{setData(undefined);setMessage('Cancellation unconfirmed. Reload and check the history before retrying.')}
   finally{setBusy(false)}
 }
 return <details><summary>Manager · Item cancellations</summary>
 <fieldset disabled={busy}><label>Review table<select value={table} onChange={e=>{
   setTable(Number(e.target.value));setData(undefined);setMessage('');
 }}>{Array.from({length:60},(_,i)=><option key={i} value={i+1}>Table {i+1}</option>)}</select></label>
 <button onClick={()=>void load()}>Load rounds</button>
 <p role="status">{message}</p>
 {data&&!data.orders.length&&<p>No cancellable rounds at this table.</p>}
 {data?.orders.map(order=><section key={order.id}>
 <b>Table {table} · {order.status} {order.group?.vehicle}</b>
 <small>{ist(order.createdAt)} IST · {order.id.slice(0,8)}</small>
 {order.lines.map(line=><form key={line.id+'-'+line.qty+'-'+order.status} onSubmit={e=>{
   e.preventDefault();void approve(order,line,e.currentTarget);
 }}>
 <b>{line.qty} × {line.name} · {line.portion}</b>
 <label>Quantity to cancel<input type="number" min="1" max={line.qty} required name="qty" defaultValue="1"/></label>
 <label>Cancellation reason<select name="reason" required defaultValue="">
 <option value="">Select a reason</option>
 {['Guest changed mind','Wrong entry','Item not available','Delay','Other'].map(r=><option key={r}>{r}</option>)}</select></label>
 <label>Note (required for Other)<input name="note" maxLength={300}/></label>
 {order.status==='SENT'&&<label><input type="checkbox" name="unused" style={{display:'inline',width:24,minWidth:24,minHeight:24}}/>
 Kitchen confirmed unused · return to today's limit if eligible</label>}
 <button>Approve cancellation</button>
 </form>)}</section>)}
 {data&&<h3>Recent cancellations · Table {table}</h3>}
 {data?.history.map(c=><section key={c.id}>
 <b>{c.qty} × {c.ticket.originalLines.find(l=>l.id===c.itemId)?.name||c.itemId} · {money(c.amountPaise)}</b>
 <p>{c.reason} {c.note} · {c.restored?'Stock restored':'Stock unchanged'}</p>
 <small>{ist(c.createdAt)} IST · {c.managerId}</small>
 </section>)}</fieldset></details>
}
