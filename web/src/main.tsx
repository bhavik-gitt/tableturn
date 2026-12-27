import {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {io} from 'socket.io-client';
import './style.css';

type User={id:string,role:'CAPTAIN'|'KITCHEN',outletId:string,outlet:{name:string},stationId:string};
type Login={token:string,user:User};
type Item={id:string,name:string,hindi:string,pricePaise:number};
type Ticket={id:string,createdAt:string,tableNo:number,lines:(Item & {qty:number})[]};
async function request(path:string,token='',data?:unknown) {
  const r=await fetch('/api/v1/'+path,{
    method:data?'POST':'GET',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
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
 {login.user.role==='CAPTAIN'?<Captain {...login}/>:<Kitchen {...login}/>}</main>
}
function Captain({user,token}:Login){
 const [menu,setMenu]=useState<Item[]>([]);
 const [qty,setQty]=useState<Record<string,number>>({});
 const [table,setTable]=useState(1);
 const [note,setNote]=useState('');
 const [busy,setBusy]=useState(false);
 const key='tt:pending:'+user.id;
 const [pending,setPending]=useState(()=>localStorage.getItem(key));
 useEffect(()=>{request('outlets/'+user.outletId+'/menu',token).then(setMenu).catch(()=>setNote('Menu unavailable. Sign in again.'))},[]);
 const total=menu.reduce((s,i)=>s+(qty[i.id]||0)*i.pricePaise,0);
 async function send(){
   setBusy(true);
   try{
     const body=pending||JSON.stringify({clientId:crypto.randomUUID(),tableNo:table,
       lines:menu.filter(i=>qty[i.id]).map(i=>({itemId:i.id,qty:qty[i.id]}))});
     localStorage.setItem(key,body);
     setPending(body);
     const saved=await request('orders',token,JSON.parse(body));
     localStorage.removeItem(key);setPending(null);setQty({});
     setNote('Table '+saved.tableNo+' · Sent to Tandoor · ₹'+saved.totalPaise/100);
   }catch{setNote('Check connection or sign in again. Retry the same order.')}
   finally{setBusy(false)}
 }
 return <><h1>ऑर्डर लें · Take order</h1>
 {pending&&<p className="warn">1 Waiting – not sent · Table {JSON.parse(pending).tableNo}</p>}
 <p role="status">{note}</p>
 <fieldset disabled={busy||!!pending}><label>टेबल · Table<select value={table} onChange={e=>setTable(+e.target.value)}>
 {Array.from({length:30},(_,i)=><option key={i}>{i+1}</option>)}</select></label>
 {menu.map(i=>{const n=qty[i.id]||0;
 const change=(delta:number)=>{setQty({...qty,[i.id]:n+delta});setNote('')};
 return <article key={i.id}><div><b>{i.hindi}</b><small>{i.name} · ₹{i.pricePaise/100}</small></div>
 <button aria-label={'Remove '+i.name} disabled={!n} onClick={()=>change(-1)}>−</button>{n}
 <button aria-label={'Add '+i.name} disabled={n>=99} onClick={()=>change(1)}>+</button></article>})}</fieldset>
 <button className="send" disabled={busy||(!total&&!pending)} onClick={send}>
 {pending?'फिर भेजें · Retry pending order':'रसोई में भेजें · Send to kitchen  ₹'+total/100}</button></>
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
