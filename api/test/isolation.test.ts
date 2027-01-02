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
   await db.booking.deleteMany({where:{outletId}});
   await db.cancellation.deleteMany({where:{outletId}});
   await db.ticket.deleteMany({where:{outletId}});
   await db.reversal.deleteMany({where:{outletId}});
   await db.bill.deleteMany({where:{outletId}});
   await db.busGroup.deleteMany({where:{outletId}});
   await db.operator.deleteMany({where:{outletId}});
   await db.session.deleteMany({where:{staff:{outletId}}});
   await db.staff.deleteMany({where:{outletId}});
   await db.item.deleteMany({where:{station:{outletId}}});
   await db.station.deleteMany({where:{outletId}});
   await db.outlet.deleteMany({where:{id:outletId}});
   await db.company.deleteMany({where:{id:{in:ids.slice(0,2)}}});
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
 const bp='outlets/'+a+'/bookings';
 const at=(minutes:number)=>new Date(Date.now()+minutes*60000).toISOString();
 const booking={clientId:randomUUID(),operator:'Demo',bus:'Test 1',passengers:20,meals:18,eta:at(60)};
 const list=async(token:string)=>(await (await call(bp,token)).json()).rows;
 assert.equal((await call(bp,kb)).status,404);
 assert.equal((await call(bp,ka,booking)).status,403);
 assert.equal((await call(bp,ca,{...booking,meals:0})).status,400);
 const retries=await Promise.all([call(bp,ca,booking),call(bp,ca,booking)]);
 assert.deepEqual(retries.map(r=>r.status).sort(),[200,201]);
 assert.equal((await call(bp,ca,{...booking,bus:'Changed'})).status,409);
 const later={...booking,clientId:randomUUID(),eta:at(75)};
 const late={...booking,clientId:randomUUID(),eta:at(-5)};
 for(const data of [later,late])assert.equal((await call(bp,manager,data)).status,201);
 assert.equal((await list(manager)).length,3);
 assert.deepEqual((await list(ka)).map((r:any)=>r.clientId),[late.clientId,booking.clientId]);
 const edit=bp+'/'+booking.clientId;
 assert.equal((await call(edit,manager,{status:'EXPECTED',revision:0,eta:at(90)})).status,204);
 assert.equal((await call(edit,ca,{status:'ARRIVED',revision:0})).status,409);
 assert.equal((await call(edit,ca,{status:'ARRIVED',revision:1})).status,204);
 assert.equal((await call(bp,ca,booking)).status,200);
 assert.equal((await call(bp+'/'+late.clientId,manager,{status:'CANCELLED',revision:0})).status,204);
 assert.equal((await list(ka)).length,0);
 assert.equal((await list(manager)).length,1);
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
 const bills='outlets/'+a+'/bills';
 const round=async(status:string,price:number)=>(await db.ticket.create({data:{
   clientId:randomUUID(),outletId:a,stationId:a,staffId:a,tableNo:55,
   lines:[{name:'Test',pricePaise:price,qty:1}],totalPaise:price,status
 }})).id;
 const one=await round('SERVED',2500);
 const sale={tableNo:55,clientId:randomUUID(),payment:'UPI',tickets:[one]};
 const two=await round('PREPARING',0);
 assert.equal((await call(bills,ca,sale)).status,403);
 assert.equal((await call(bills,qr,sale)).status,403);
 assert.equal((await call('outlets/'+b+'/bills',cashier,sale)).status,404);
 assert.equal((await call(bills,cashier,{...sale,totalPaise:1})).status,400);
 assert.equal((await call(bills,cashier,{...sale,tickets:[one,two]})).status,409);
 await db.ticket.update({where:{id:two},data:{status:'SERVED'}});
 assert.equal((await call(bills,cashier,sale)).status,409);
 sale.tickets.push(two);
 const both=await Promise.all([sale,{...sale,clientId:randomUUID()}].map(async data=>({data,r:await call(bills,cashier,data)})));
 assert.deepEqual(both.map(x=>x.r.status).sort(),[201,409]);
 const win=both.find(x=>x.r.status===201)!;
 const receipt=await win.r.json();
 const retry=await call(bills,cashier,win.data);
 assert.equal(retry.status,200);
 assert.equal((await retry.json()).id,receipt.id);
 const history=await (await call(bills+'?tableNo=55',cashier)).json();
 assert.equal(history.rounds.length,0);
 assert.equal(history.history[0].totalPaise,2500);
 assert.equal(history.history[0].snapshot.length,2);
 await assert.rejects(db.bill.update({where:{id:receipt.id},data:{payment:'CASH'}}),/cannot be edited/);
 const reverse=bills+'/'+receipt.id+'/reverse';
 assert.equal((await call(reverse,cashier,{reason:' '})).status,400);
 const confirmation=await call(reverse,cashier,{reason:'wrong table'});
 assert.equal(confirmation.status,201);
 assert.equal((await confirmation.json()).billId,receipt.id);
 assert.equal((await call(reverse,cashier,{reason:'again'})).status,409);
 const second=a+'-second';
 ids.push(second);
 await db.outlet.create({data:{id:second,name:'Second',companyId:a}});
 await db.staff.create({data:{id:second,outletId:second,role:'CASHIER',pinHash}});
 const historic=async(outletId:string,stamp:string,amount:number)=>db.bill.create({data:{outletId,staffId:outletId,
   payment:'CASH',tableNo:1,clientId:randomUUID(),snapshot:[],totalPaise:amount,createdAt:new Date('2025-01-'+stamp+'+05:30')}});
 const early=await historic(a,'01T06:00:00',100);
 await historic(a,'01T14:00:00',200);
 await historic(second,'01T22:00:00',300);
 await historic(b,'01T15:00:00',9000);
 await historic(a,'02T05:59:59',400);
 const report='reports/day?date=2025-01-01&outletId=';
 assert.equal((await call(report+a)).status,401);
 assert.equal((await call(report+b,viewer)).status,404);
 assert.equal((await call(report+a,cashier)).status,403);
 assert.equal((await call(report+'all',manager)).status,404);
 assert.equal((await call(report.replace('2025','2099')+a,viewer)).status,409);
 // R25: later transactions must leave the completed day and all shifts intact.
 const closedReports=async()=>{
   const read=async(path:string,token:string)=>{
     const res=await call(path,token);
     assert.equal(res.status,200);
     return res.json();
   };
   return Promise.all([
     read(report+'all',viewer),read(report+a,manager),read(report+second,viewer),
     ...['06','14','22'].map(shift=>read(report+'all&shift='+shift,admin))
   ]);
 };
 const closedBaseline=await closedReports();
 assert.deepEqual(closedBaseline.map(r=>r.totals.net),[1000,700,300,100,200,700]);
 // Attach an already settled round to the historical fixture, then try to
 // backdate a new order and modify the paid round through the actual API.
 const settled=await db.ticket.create({data:{
   clientId:randomUUID(),outletId:a,staffId:a,stationId:a,tableNo:1,
   status:'SERVED',createdAt:early.createdAt,stockDay:'2025-01-01',billId:early.id,
   lines:[{id:a,stationId:a,qty:1,pricePaise:100}],totalPaise:100
 }});
 const beforeCount=await db.ticket.count({where:{outletId:a}});
 for(const key of ['date','businessDate','stockDay','createdAt','orderDate','businessDay']){
   const stamp=key==='createdAt'?early.createdAt.toISOString():'2025-01-01';
   const attempt={...order,clientId:randomUUID(),[key]:stamp};
   assert.equal((await call('orders',ca,attempt)).status,400,key);
   assert.equal((await call('orders/'+settled.id+'/status',cashier,{status:'SERVED',[key]:stamp})).status,400,key);
 }
 assert.equal((await call('orders/'+settled.id+'/cancel',manager,{
   clientId:randomUUID(),itemId:a,qty:1,expectedQty:1,reason:'Wrong entry',unused:false
 })).status,409);
 assert.equal(await db.ticket.count({where:{outletId:a}}),beforeCount);
 assert.deepEqual(await db.ticket.findUnique({where:{id:settled.id}}),settled);
 assert.deepEqual(await closedReports(),closedBaseline,'Rejected writes changed a closed report');
 assert.equal((await call(report+second,manager)).status,404);
 await historic(a,'02T06:00:00',500);
 await db.reversal.create({data:{outletId:a,billId:early.id,staffId:a,reason:'mistake',createdAt:new Date('2025-01-02T07:00:00+05:30')}});
 assert.deepEqual(await closedReports(),closedBaseline,'Next-day sale or reversal changed a closed report');
 assert.equal(closedBaseline[0].outlets.reduce((n:number,o:any)=>n+o.net,0),1000);
 const next=await (await call(report.replace('01-01','01-02')+a,viewer)).json();
 assert.deepEqual([next.totals.gross,next.totals.reversed,next.totals.net,next.totals.payments.CASH],[500,100,400,400]);
 assert.equal(next.entries[1].reason,'mistake');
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
 const groups='outlets/'+a+'/groups';
 await db.operator.createMany({data:['standard','discount'].map(key=>({outletId:a,key,name:key,route:'Test',payment:'Cash',
  deal:key==='standard'?'Menu rate':'10% off'}))});
 const arrival={key:'standard',vehicle:'AB-42',tables:[10],passengers:42,drivers:1,cleaners:1};
 assert.equal((await call(groups,ca,arrival)).status,403);
 assert.equal((await call(groups,cb)).status,404);
 assert.equal((await call(groups,qr)).status,403);
 assert.equal((await call(groups,manager,{...arrival,tables:[3]})).status,409);
 const candidates=await Promise.all(['AB-42','XY-42'].map(vehicle=>call(groups,manager,{...arrival,vehicle})));
 assert.deepEqual(candidates.map(r=>r.status).sort(),[201,409]);
 const bus=await candidates.find(r=>r.status===201)!.json();
 const groupId=bus.id;
 assert.equal((await call(groups+'/'+groupId+'/tables',manager,{tables:[11]})).status,204);
 assert.equal((await (await call(groups+'/tables',ca)).json()).length,2);
 assert.equal((await (await call(groups+'/tables',qr)).json()).length,0);
 await db.item.update({where:{id:target},data:{soldOut:false,dailyLimit:null}});
 const ordinary=await (await call('orders',ca,{...mixed(),tableNo:9})).json();
 assert.equal((await call('orders',ca,{...mixed(),tableNo:10})).status,409);
 const firstBus={...mixed(),groupId,tableNo:10};
 const g1=await (await call('orders',ca,firstBus)).json();
 const g2=await (await call('orders',ca,{...mixed(),groupId,tableNo:11})).json();
 const collect={clientId:randomUUID(),groupId,tableNo:10,payment:'CASH',tickets:[g1.id,g2.id]};
 assert.equal((await call(bills,cashier,collect)).status,409);
 for(const [station,auth] of [[a,ka],[otherStation,cook]]){
   const queue=await (await call('kitchen/tickets?station='+station,auth)).json();
   const subset=queue.filter((q:any)=>[ordinary.id,g1.id,g2.id].includes(q.ticketId));
   assert.deepEqual(subset.map((q:any)=>q.tableNo),station===a?[9,10,11]:[10,11,9]);
   for(const slip of subset.filter((q:any)=>q.tableNo!==9)){
     assert.equal(slip.group.vehicle,bus.vehicle);
     assert.equal((await call('kitchen/tickets/'+slip.id+'/ready',auth,{})).status,204);
   }
 }
 for(const id of collect.tickets)assert.equal((await call('orders/'+id+'/status',cashier,{status:'SERVED'})).status,200);
 assert.equal((await call(bills,cashier,{...collect,groupId:undefined,tickets:[g1.id]})).status,409);
 assert.equal((await call(bills,cashier,{...collect,payment:'UPI'})).status,409);
 const receipts=await Promise.all([call(bills,cashier,collect),call(bills,cashier,collect)]);
 assert.deepEqual(receipts.map(r=>r.status).sort(),[200,201]);
 const paid=await (await call(bills+'?tableNo=11',cashier)).json();
 assert.equal(paid.history[0].totalPaise,12000);
 assert.equal(paid.history[0].group.vehicle,bus.vehicle);
 assert.equal((await call('orders',ca,firstBus)).status,200);
 assert.equal((await call('orders',ca,{...firstBus,clientId:randomUUID()})).status,409);
 const hold=await (await call(groups,manager,{...arrival,key:'discount'})).json();
 const extra=await (await call('orders',ca,{...mixed(),tableNo:10,groupId:hold.id})).json();
 await db.ticket.update({where:{id:extra.id},data:{status:'SERVED'}});
 assert.equal((await call(bills,cashier,{...collect,groupId:hold.id,clientId:randomUUID(),tickets:[extra.id]})).status,409);
 // The monthly quote uses served snapshots across tables, never a client-supplied sum.
 await db.operator.create({data:{outletId:a,key:'monthly',name:'Test',route:'Test',
  deal:'Rs 180 thali per pax, driver+cleaner free',payment:'Monthly'}});
 const monthly=await (await call(groups,manager,{...arrival,vehicle:'TEST42',key:'monthly',tables:[33,34]})).json();
 const thali=randomUUID(),lassi=randomUUID(),driver=randomUUID(),cleaner=randomUUID();
 await db.item.createMany({data:[
  {stationId:a,id:thali,name:'Dhaba Thali',category:'Thali',pricePaise:28000,hindi:'थाली'},
  {stationId:a,id:driver,name:'Driver Thali',category:'Thali',pricePaise:28000,hindi:'थाली'},
  {stationId:a,id:cleaner,name:'Cleaner Thali',category:'Thali',pricePaise:28000,hindi:'थाली'},
  {stationId:a,id:lassi,name:'Sweet Lassi',category:'Drinks',pricePaise:8000,hindi:'लस्सी'}
 ]});
 const idsForQuote:string[]=[];
 for(const tableNo of monthly.tables){
   const response=await call('orders',ca,{tableNo,clientId:randomUUID(),groupId:monthly.id,
    lines:[{itemId:thali,qty:21},{itemId:lassi,qty:2},{itemId:tableNo===33?driver:cleaner,qty:1}]});
   assert.equal(response.status,201);
   idsForQuote.push((await response.json()).id);
 }
 const quote=async()=> (await (await call(groups,cashier)).json()).rows.find((g:any)=>g.id===monthly.id).preview;
 assert.match((await quote()).hold,/Serve/);
 await db.ticket.updateMany({where:{id:{in:idsForQuote}},data:{status:'SERVED'}});
 await db.item.update({where:{id:lassi},data:{pricePaise:9000}});
 const estimate=await quote();
 assert.deepEqual([estimate.drivers,estimate.cleaners],[1,1]);
 assert.equal(estimate.mealsPaise,756000);
 assert.equal(estimate.extrasPaise,32000);
 assert.equal(estimate.totalPaise,788000);
 assert.equal((await call(bills,cashier,{groupId:monthly.id,clientId:randomUUID(),tableNo:33,
   tickets:idsForQuote,payment:'CASH'})).status,409);
 await db.ticket.update({where:{id:idsForQuote[0]},data:{status:'CANCELLED'}});
 assert.match((await quote()).hold,/quantities/);
 const reqOrder={...mixed(),tableNo:25};
 const original=await (await call('orders',ca,reqOrder)).json();
 const url='orders/'+original.id+'/cancel';
 const cancel={clientId:randomUUID(),itemId:a,expectedQty:2,qty:1,reason:'Other',note:'Guest changed portions',unused:true};
 const sold=async()=> (await db.item.findUniqueOrThrow({where:{id:a}})).sold;
 const before=await sold();
 for(const user of [ka,ca,cashier,admin,qr,viewer])assert.equal((await call(url,user,cancel)).status,403);
 assert.equal((await call(url,manager,{...cancel,note:' '})).status,400);
 assert.equal((await call(url,manager,{...cancel,qty:3})).status,409);
 const attempts=await Promise.all([call(url,manager,cancel),call(url,manager,cancel)]);
 assert.deepEqual(attempts.map(r=>r.status).sort(),[200,201]);
 assert.equal(await sold(),before-1);
 assert.equal((await call(url,manager,{...cancel,clientId:randomUUID()})).status,409);
 const replay=await call('orders',ca,reqOrder);
 assert.equal(replay.status,200);
 assert.equal((await replay.json()).totalPaise,3500);
 const slip25=async(token:string,station:string)=>(await (await call('kitchen/tickets?station='+station,token)).json()).find((s:any)=>s.ticketId===original.id);
 const entry=await slip25(ka,a);
 assert.equal(entry.lines[0].qty,1);
 const startPath='kitchen/tickets/'+entry.id+'/start';
 assert.equal((await call(startPath,cook,{})).status,404);
 assert.equal((await call(startPath,ka,{})).status,204);
 const finish={...cancel,expectedQty:1,clientId:randomUUID()};
 assert.equal((await call(url,manager,finish)).status,409);
 assert.equal((await call(url,manager,{...finish,unused:false})).status,201);
 assert.equal(await sold(),before-1);
 assert.equal(await slip25(ka,a),undefined);
 assert.equal((await slip25(cook,otherStation)).lines[0].id,target);
 const last={...finish,itemId:target,unused:false,clientId:randomUUID()};
 assert.equal((await call(url,manager,last)).status,201);
 assert.equal(await slip25(cook,otherStation),undefined);
 assert.equal((await (await call('orders',ca,reqOrder)).json()).status,'CANCELLED');
 assert.equal((await (await call(bills+'?tableNo=25',cashier)).json()).rounds.length,0);
 const review='outlets/'+a+'/cancellations?tableNo=25';
 assert.equal((await call(review,cb)).status,404);
 const approvals=await (await call(review,manager)).json();
 assert.equal(approvals.history.length,3);
 assert.equal(approvals.history.filter((r:any)=>r.restored).length,1);
 assert.equal((await call('orders/'+one+'/cancel',manager,{...cancel,clientId:randomUUID()})).status,409);
 const yesterday=await (await call('orders',ca,{...order,clientId:randomUUID(),tableNo:26})).json();
 await db.ticket.update({where:{id:yesterday.id},data:{stockDay:'2000-01-01'}});
 const noReturn=await call('orders/'+yesterday.id+'/cancel',manager,{...cancel,clientId:randomUUID()});
 assert.equal((await noReturn.json()).restored,false);
 assert.equal((await call('staff/'+a+'k/disable',admin,{})).status,204);
 assert.equal((await call(query,ka)).status,401);
 assert.equal((await call('auth/login','',{id:a+'k',pin:'0345'})).status,401);
 assert.equal((await call('outlets/'+b+'/menu',cb)).status,200);
 // Table 40 is open seating, 41–60 are AC. Replay must preserve original prices.
 await db.outlet.update({where:{id:a},data:{name:'Murthal'}});
 await db.item.update({where:{id:a},data:{category:'Curry',acPaise:3300}});
 const readRate=async(table:number)=>(await (await call('outlets/'+a+'/menu?tableNo='+table,ca)).json()).find((row:any)=>row.id===a).pricePaise;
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
