import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {db,hashPin} from '../src/db.js';
import {app} from '../src/app.js';

test('tenant boundaries, role restrictions, server totals and concurrent retries',async t=>{
 const server=app.listen(0,'127.0.0.1');
 await once(server,'listening');
 const address=server.address();
 assert(address && typeof address!=='string');
 const root='http://127.0.0.1:'+address.port+'/api/v1/';
 const ids=[randomUUID(),randomUUID()];
 t.after(async()=>{
   server.close();
   const outletId={in:ids};
   await db.ticket.deleteMany({where:{outletId}});
   await db.session.deleteMany({where:{staff:{outletId}}});
   await db.staff.deleteMany({where:{outletId}});
   await db.item.deleteMany({where:{station:{outletId}}});
   await db.station.deleteMany({where:{outletId}});
   await db.outlet.deleteMany({where:{id:outletId}});
   await db.company.deleteMany({where:{id:outletId}});
   await db.$disconnect();
 });
 const pinHash=await hashPin('0345');
 for(const id of ids){
   await db.company.create({data:{id,name:id,outlets:{create:{id,name:id}}}});
   await db.station.create({data:{id,name:id,outletId:id,menu:{create:{id,name:'Bread',hindi:'रोटी',pricePaise:2500}}}});
   await db.staff.createMany({data:[{id,outletId:id,role:'CAPTAIN',pinHash},{id:id+'k',outletId:id,role:'KITCHEN',stationId:id,pinHash}]});
 }
 const [a,b]=ids;
 await db.staff.createMany({data:(['ADMIN','CASHIER','SHIFT_MANAGER','VIEWER'] as const).map(role=>({
   id:a+role,outletId:a,role,pinHash
 }))});
 const call=(path:string,token='',body?:unknown)=>fetch(root+path,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)});
 const login=async(id:string)=>(await (await call('auth/login','',{id,pin:'0345'})).json()).token;
 const ca=await login(a),cb=await login(b),ka=await login(a+'k'),kb=await login(b+'k');
 assert.equal((await call('auth/login','',{id:a,pin:'1234'})).status,401);
 assert.equal((await call('outlets/'+a+'/menu',cb)).status,404);
 assert.equal((await call('outlets/'+a+'/menu',ca)).status,200);
 const order={clientId:randomUUID(),tableNo:3,lines:[{itemId:a,qty:2}],totalPaise:1};
 assert.equal((await call('orders',ka,order)).status,403);
 assert.equal((await call('orders',cb,order)).status,404);
 const responses=await Promise.all([call('orders',ca,order),call('orders',ca,order)]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,201]);
 const [x,y]=await Promise.all(responses.map(r=>r.json()));
 assert.equal(x.id,y.id);
 assert.equal(x.totalPaise,5000);
 assert.equal((await call('orders',ca,{...order,tableNo:2})).status,409);
 assert.equal((await call('orders/'+x.id,cb)).status,404);
 assert.equal((await call('orders/'+x.id,ca)).status,200);
 const query='kitchen/tickets?station='+a;
 assert.equal((await call(query,ca)).status,403);
 assert.equal((await call(query,kb)).status,404);
 assert.equal((await (await call(query,ka)).json()).length,1);
 const admin=await login(a+'ADMIN');
 const viewer=await login(a+'VIEWER');
 const cashier=await login(a+'CASHIER');
 const manager=await login(a+'SHIFT_MANAGER');
 const roster=await (await call('staff',admin)).json();
 assert.equal(roster.length,6);
 assert.ok(roster.every((s:any)=>s.id.startsWith(a)&&!('pinHash' in s)));
 for(const token of [viewer,cashier,manager,ka,ca]){
   assert.equal((await call('staff',token)).status,403);
   assert.equal((await call('staff/'+a+'/disable',token,{})).status,403);
 }
 assert.equal((await call('staff/'+b+'/disable',admin,{})).status,404);
 assert.equal((await call('staff/'+a+'ADMIN/disable',admin,{})).status,409);
 assert.equal((await call('outlets/'+a+'/menu',cashier)).status,200);
 assert.equal((await call('outlets/'+b+'/menu',cashier)).status,404);
 assert.equal((await call('orders/'+x.id,viewer)).status,403);
 const stockUrl='outlets/'+a+'/stock/';
 const target=a+'-limit',otherStation=a+'-oven';
 await db.station.create({data:{id:otherStation,outletId:a,name:'Tandoor',menu:{create:{
   id:target,name:'Naan',hindi:'नान',pricePaise:1000,category:'Tandoor'
 }}}});
 await db.staff.create({data:{id:a+'cook',outletId:a,role:'KITCHEN',stationId:otherStation,pinHash}});
 const cook=await login(a+'cook');
 const table=await call('outlets/'+a+'/table-links',manager,{tableNo:3});
 const qr=(await table.json()).token;
 assert.equal((await call('table',qr)).status,200);
 assert.equal((await call('orders',qr,{...order,tableNo:4})).status,403);
 assert.equal((await call('orders',ca,{...order,source:'COUNTER'})).status,403);
 assert.equal((await call('orders/'+x.id,qr)).status,403);
 assert.equal((await call('outlets/'+b+'/menu',qr)).status,404);
 const mixed=()=>({...order,clientId:randomUUID(),lines:[{itemId:a,qty:2,pricePaise:1},{itemId:target,qty:1,pricePaise:1}]});
 for(const [token,source] of [[ca,'CAPTAIN'],[cashier,'COUNTER'],[manager,'ORDER_DESK'],[qr,'TABLE_QR']]){
   const r=await call('orders',token,mixed());
   assert.equal(r.status,201);
   const data=await r.json();
   assert.equal(data.totalPaise,6000);
   assert.equal(data.source,source);
   const saved=await (await call('orders/'+data.id,ca)).json();
   assert.equal(saved.source,source);
   const status='orders/'+data.id+'/status';
   assert.equal((await call(status,manager,{status:'SERVED'})).status,409);
   assert.equal((await (await call('orders/'+data.id,ca)).json()).status,'SENT');
   const slip=async(station:string,auth:string)=>(await (await call('kitchen/tickets?station='+station,auth)).json()).find((s:any)=>s.ticketId===data.id);
   const main=await slip(a,ka),oven=await slip(otherStation,cook);
   assert.deepEqual(main.lines.map((i:any)=>i.id),[a]);
   assert.deepEqual(oven.lines.map((i:any)=>i.id),[target]);
   const ready=(id:string,auth:string)=>call('kitchen/tickets/'+id+'/ready',auth,{});
   assert.equal((await ready(main.id,cook)).status,404);
   assert.equal((await ready(main.id,ka)).status,204);
   assert.equal((await (await call('orders/'+data.id,ca)).json()).status,'PREPARING');
   assert.equal((await ready(oven.id,cook)).status,204);
   assert.equal(await slip(otherStation,cook),undefined);
   assert.equal((await (await call('orders/'+data.id,ca)).json()).status,'READY');
   assert.equal((await call(status,manager,{status:'SERVED'})).status,200);
 }
 const stock={soldOut:false,dailyLimit:5};
 assert.equal((await call(stockUrl+target,qr,stock)).status,403);
 assert.equal((await call(stockUrl+target,admin,stock)).status,204);
 const race=await Promise.all([call('orders',ca,mixed()),call('orders',cashier,mixed())]);
 assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
 assert.equal((await db.item.findUniqueOrThrow({where:{id:target}})).sold,5);
 assert.equal((await db.item.findUniqueOrThrow({where:{id:a}})).sold,12);
 await db.item.update({where:{id:target},data:{businessDate:'2020-01-01'}});
 assert.equal((await call('orders',qr,mixed())).status,201);
 assert.equal((await db.item.findUniqueOrThrow({where:{id:target}})).sold,1);
 assert.equal((await call(stockUrl+target,manager,{...stock,soldOut:true})).status,204);
 const board='outlets/'+a+'/sold-out';
 for(const actor of [cashier,ca,manager,qr,cook]){
   const sold=await (await call(board,actor)).json();
   assert.deepEqual(sold.map((x:any)=>x.id),[target]);
 }
 assert.equal((await call(board,cb)).status,404);
 for(const auth of [ca,qr,manager,cashier])assert.equal((await call('orders',auth,mixed())).status,409);
 assert.equal((await call('staff/'+a+'k/disable',admin,{})).status,204);
 assert.equal((await call(query,ka)).status,401);
 assert.equal((await call('auth/login','',{id:a+'k',pin:'0345'})).status,401);
 assert.equal((await call('outlets/'+b+'/menu',cb)).status,200);
 // Table 40 is open seating, 41–60 are AC. Replay must preserve original prices.
 await db.outlet.update({where:{id:a},data:{name:'Murthal'}});
 await db.item.update({where:{id:a},data:{category:'Curry',acPaise:3300}});
 const readRate=async(table:number)=>(await (await call('outlets/'+a+'/menu?tableNo='+table,ca)).json())[0].pricePaise;
 assert.equal(await readRate(40),2500);
 assert.equal(await readRate(41),4300);
 assert.equal(await readRate(60),4300);
 assert.equal((await call('outlets/'+a+'/menu?tableNo=61',ca)).status,400);
 const acOrder={...order,tableNo:41,clientId:randomUUID()};
 const acTicket=await (await call('orders',ca,acOrder)).json();
 assert.equal(acTicket.totalPaise,8600);
 await db.item.update({where:{id:a},data:{active:false}});
 assert.equal((await (await call('orders',ca,acOrder)).json()).id,acTicket.id);
 assert.equal((await call('orders',ca,{...acOrder,clientId:randomUUID()})).status,404);
 await assert.rejects(db.item.update({where:{id:a},data:{mrpPaise:2000}}),/Item_rates/);
 assert.equal((await call('imports/menu',ca,{})).status,403);
 assert.equal((await call('imports/menu',admin,{})).status,400);
 await call('auth/logout',ca,{});
 assert.equal((await call('orders/'+x.id,ca)).status,401);
});
