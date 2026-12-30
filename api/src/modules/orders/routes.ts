import {lockTable} from "../billing.js";
import {randomBytes} from 'node:crypto';
import {digest} from '../../db.js';
import '../menu.js';
import {z} from 'zod';
import {Prisma} from '@prisma/client';
import {api} from '../auth/routes.js';
import {db} from '../../db.js';
const input=z.object({
  groupId:z.string().uuid().nullable().optional(),
  source:z.enum(["CAPTAIN","COUNTER","TABLE_QR","ORDER_DESK"]).optional(),clientId:z.string().uuid(),tableNo:z.number().int().min(1).max(60),
  lines:z.array(z.object({itemId:z.string().max(80),qty:z.number().int().min(1).max(99)})).min(1).max(50)
});
export function rate(item:{pricePaise:number,acPaise:number|null,category:string,mrpPaise:number|null},outlet:string,table:number){
  if(item.mrpPaise!==null)return item.mrpPaise;
  if(table<=40)return item.pricePaise;
  const extra=/^murthal$/i.test(outlet.trim())&&item.category.toLowerCase()==='curry'?1000:0;
  return (item.acPaise??item.pricePaise)+extra;
}
const channels:Record<string,string>={CAPTAIN:'CAPTAIN',CASHIER:'COUNTER',SHIFT_MANAGER:'ORDER_DESK',GUEST:'TABLE_QR'};
const manages=(role:string)=>['ADMIN','SHIFT_MANAGER'].includes(role);
export function serviceClock(now=Date.now()){
  // IST has a fixed UTC+5:30 offset. The service day starts at 06:00 IST.
  const local=new Date(now+330*60000);
  return {minute:local.getUTCHours()*60+local.getUTCMinutes(),day:new Date(now-30*60000).toISOString().slice(0,10)};
}
type Stock=Prisma.ItemGetPayload<{}>;
function available(item:Stock,{minute,day}:ReturnType<typeof serviceClock>){
  const {startMinute:a,endMinute:b}=item;
  const open=a<b?minute>=a&&minute<b:minute>=a||minute<b;
  const sold=item.businessDate===day?item.sold:0;
  return !item.active||item.soldOut||!open?0:item.dailyLimit===null?Infinity:Math.max(0,item.dailyLimit-sold);
}
api.post('/outlets/:id/table-links',async(req,res)=>{
  const {role,outletId,id}=res.locals.user;
  if(outletId!==req.params.id)return res.sendStatus(404);
  if(!manages(role))return res.sendStatus(403);
  const tableNo=req.body?.tableNo;
  if(!Number.isInteger(tableNo)||tableNo<1||tableNo>60)return res.sendStatus(400);
  const token='table_'+randomBytes(32).toString('hex');
  const data={digest:digest(token),staffId:id,expires:new Date(Date.now()+8*3600000)};
  await db.tableLink.upsert({where:{outletId_tableNo:{outletId,tableNo}},create:{...data,outletId,tableNo},update:data});
  res.json({token,tableNo,expires:data.expires});
});
api.get('/outlets/:id/menu',async(req,res)=>{
  const user=res.locals.user;
  if(req.params.id!==user.outletId)return res.sendStatus(404);
  if(!channels[user.role]&&!manages(user.role))return res.sendStatus(403);
  const all=req.query.manage==='true';
  if(all&&!manages(user.role))return res.sendStatus(403);
  const table=user.tableNo??Number(req.query.tableNo??1);
  if(!Number.isInteger(table)||table<1||table>60)return res.sendStatus(400);
  const clock=serviceClock();
  const items=await db.item.findMany({where:{active:true,station:{outletId:user.outletId}},orderBy:{pricePaise:'asc'}});
  res.json(items.filter(i=>all||available(i,clock)>0).map(i=>({
    id:i.id,name:i.name,hindi:i.hindi,category:i.category,portion:i.portion,stationId:i.stationId,
    pricePaise:rate(i,user.outlet.name,table),acPaise:rate(i,user.outlet.name,41),
    ...(all?{soldOut:i.soldOut,dailyLimit:i.dailyLimit,sold:i.businessDate===clock.day?i.sold:0,startMinute:i.startMinute,endMinute:i.endMinute}:{})
  })));
});
const change=z.object({
  soldOut:z.boolean(),dailyLimit:z.number().int().min(0).max(100000).nullable(),
  startMinute:z.number().int().min(0).max(1439).default(0),
  endMinute:z.number().int().min(1).max(1440).default(1440)
}).strict().refine(x=>x.startMinute!==x.endMinute);
api.post('/outlets/:id/stock/:item',async(req,res)=>{
  const {outletId,role}=res.locals.user;
  if(outletId!==req.params.id)return res.sendStatus(404);
  if(!manages(role))return res.sendStatus(403);
  const data=change.safeParse(req.body);
  if(!data.success)return res.sendStatus(400);
  const updated=await db.item.updateMany({where:{id:req.params.item,station:{outletId}},data:data.data});
  res.sendStatus(updated.count?204:404);
});
api.get('/orders/:id',async(req,res)=>{
  if(!['CAPTAIN','CASHIER','SHIFT_MANAGER','ADMIN'].includes(res.locals.user.role))return res.sendStatus(403);
  const order=await db.ticket.findFirst({where:{id:req.params.id,outletId:res.locals.user.outletId}});
  if(!order)return res.sendStatus(404);
  res.json(order);
});
class Refused extends Error{
  constructor(public status:number,message:string){super(message)}
}
api.post('/orders',async(req,res)=>{
  const {outletId,id:staffId,role,tableNo:fixed,outlet}=res.locals.user;
  const source=channels[role];
  if(!source)return res.sendStatus(403);
  const parsed=input.safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  const {clientId,tableNo,lines,groupId=null}=parsed.data;
  if((fixed&&tableNo!==fixed)||(parsed.data.source&&parsed.data.source!==source))return res.sendStatus(403);
  const ids=lines.map(l=>l.itemId);
  if(new Set(ids).size!==ids.length)return res.sendStatus(400);
  try{
    const result=await db.$transaction(async tx=>{
      await lockTable(tx,outletId,tableNo);
      // Serialize retries of the same order before locking items in stable order.
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${outletId}),hashtext(${clientId}))`;
      const old=await tx.ticket.findUnique({where:{outletId_clientId:{outletId,clientId}}});
      if(old){
        const saved=old.lines as {id:string,qty:number}[];
        if(old.groupId!==groupId||old.staffId!==staffId||old.source!==source||old.tableNo!==tableNo||saved.length!==lines.length||
           saved.some((l,i)=>l.id!==lines[i].itemId||l.qty!==lines[i].qty))throw new Refused(409,'Order ID conflict');
        return {order:old,stations:[] as string[]};
      }
      // Offline orders must never follow a reassigned table to a different bus.
      const active=await tx.busGroup.findFirst({where:{outletId,closedAt:null,tables:{has:tableNo}},select:{id:true}});
      if((active?.id??null)!==groupId)throw new Refused(409,'Table assignment changed');
      await tx.$queryRaw`SELECT i.id FROM "Item" i JOIN "Station" s ON i."stationId"=s.id
        WHERE s."outletId"=${outletId} AND i.id IN (${Prisma.join(ids)}) ORDER BY i.id FOR UPDATE OF i`;
      const items=await tx.item.findMany({where:{active:true,id:{in:ids},station:{outletId}}});
      if(items.length!==lines.length)throw new Refused(404,'Not found');
      const clock=serviceClock();
      const detail=lines.map(({itemId,qty})=>{
        const i=items.find(i=>i.id===itemId)!;
        if(available(i,clock)<qty)throw new Refused(409,'Unavailable or daily limit reached');
        return {id:i.id,stationId:i.stationId,name:i.name,hindi:i.hindi,category:i.category,portion:i.portion,
          pricePaise:rate(i,outlet.name,tableNo),qty};
      });
      const totalPaise=detail.reduce((a,l)=>a+l.qty*l.pricePaise,0);
      if(totalPaise>2147483647)throw new Refused(422,'Total too large');
      for(const line of detail){
        const item=items.find(i=>i.id===line.id)!;
        const sold=(item.businessDate===clock.day?item.sold:0)+line.qty;
        await tx.item.update({where:{id:line.id},data:{sold,businessDate:clock.day}});
      }
      const stations=[...new Set(detail.map(d=>d.stationId))];
      const order=await tx.ticket.create({data:{groupId,outletId,staffId,clientId,source,stationId:stations[0],tableNo,lines:detail,totalPaise}});
      await tx.stationSlip.createMany({data:stations.map(stationId=>({stationId,outletId,ticketId:order.id,
        lines:detail.filter(l=>l.stationId===stationId)}))});
      return {order,stations};
    });
    for(const station of result.stations)req.app.get('io')?.to(station).emit('ticketsChanged');
    res.status(result.stations.length?201:200).json(result.order);
  }catch(e){
    if(e instanceof Refused)return res.status(e.status).json({error:e.message});
    throw e;
  }
});
api.post('/orders/:id/status',async(req,res)=>{
  const {role,outletId}=res.locals.user;
  if(!['CAPTAIN','CASHIER','SHIFT_MANAGER'].includes(role))return res.sendStatus(403);
  const id=req.params.id;
  const order=await db.ticket.findFirst({where:{id,outletId}});
  if(!order)return res.sendStatus(404);
  const status=req.body?.status;
  if(!((order.status==='SENT'&&status==='PREPARING')||(order.status==='READY'&&status==='SERVED')))return res.sendStatus(409);
  const r=await db.ticket.updateMany({where:{id,outletId,status:order.status},data:{status}});
  if(!r.count)return res.sendStatus(409);
  res.json({id,status});
});
api.get('/kitchen/tickets',async(req,res)=>{
  const {role,outletId,stationId}=res.locals.user;
  if(role!=='KITCHEN')return res.sendStatus(403);
  if(!stationId||req.query.station!==stationId)return res.sendStatus(404);
  const slips=await db.stationSlip.findMany({where:{outletId,stationId,ready:false},
    include:{ticket:{select:{tableNo:true,source:true,group:{select:{vehicle:true}}}}},orderBy:[{createdAt:'asc'},{id:'asc'}]});
  // Stable sort preserves arrival order within each priority.
  if(res.locals.user.station?.name.trim().toLowerCase()==='tandoor'){
    slips.sort((a,b)=>Number(!!b.ticket.group)-Number(!!a.ticket.group));
  }
  res.json(slips.map(({ticket,...slip})=>({...slip,...ticket})));
});
api.post('/kitchen/tickets/:id/ready',async(req,res)=>{
  const {role,outletId,stationId}=res.locals.user;
  if(role!=='KITCHEN'||!stationId)return res.sendStatus(403);
  const slip=await db.stationSlip.findFirst({where:{id:req.params.id,outletId,stationId}});
  if(!slip)return res.sendStatus(404);
  await db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id=${slip.ticketId} FOR UPDATE`;
    const changed=await tx.stationSlip.updateMany({where:{id:slip.id,ready:false},data:{ready:true}});
    if(!changed.count)return;
    const remaining=await tx.stationSlip.count({where:{ticketId:slip.ticketId,ready:false}});
    await tx.ticket.update({where:{id:slip.ticketId},data:{status:remaining?'PREPARING':'READY'}});
  });
  req.app.get('io')?.to(stationId).emit('ticketsChanged');
  res.sendStatus(204);
});

// Outlet-wide sold-out board. Keep existing tickets visible during a stock change.
api.get('/outlets/:id/sold-out',async(req,res)=>{
  const {role,outletId}=res.locals.user;
  if(outletId!==req.params.id)return res.sendStatus(404);
  if(role==='VIEWER')return res.sendStatus(403);
  const {day}=serviceClock();
  const items=await db.item.findMany({
    where:{active:true,station:{outletId},OR:[{soldOut:true},{dailyLimit:{not:null}}]},
    orderBy:{name:'asc'}
  });
  res.json(items.filter(i=>i.soldOut||(i.dailyLimit!==null&&(i.businessDate===day?i.sold:0)>=i.dailyLimit))
    .map(({id,name,hindi,portion})=>({id,name,hindi,portion})));
});

// CR-01 is a kitchen forecast. Arrival never bills or changes station queues.
const bookings='/outlets/:id/bookings';
const bookingInput=z.object({
  clientId:z.string().uuid(),operator:z.string().trim().min(1).max(100),
  bus:z.string().trim().min(1).max(32),passengers:z.number().int().positive().max(9999),
  meals:z.number().int().positive().max(9999),eta:z.iso.datetime()
}).strict();
const access=(role:string)=>manages(role)||role==='CAPTAIN';
const visible={clientId:true,bus:true,operator:true,passengers:true,meals:true,eta:true,status:true,revision:true};
api.get(bookings,async(req,res)=>{
  const {role,outletId}=res.locals.user;
  if(req.params.id!==outletId)return res.sendStatus(404);
  if(!access(role)&&role!=='KITCHEN')return res.sendStatus(403);
  const now=Date.now();
  const rows=await db.booking.findMany({
    where:{outletId,status:'EXPECTED',...(role==='KITCHEN'?{eta:{lte:new Date(now+3600000)}}:{})},
    select:visible,orderBy:[{eta:'asc'},{clientId:'asc'}]
  });
  res.json({now,rows});
});
api.post(bookings,async(req,res)=>{
  const {role,outletId,id,outlet}=res.locals.user;
  if(req.params.id!==outletId)return res.sendStatus(404);
  if(!access(role))return res.sendStatus(403);
  const parsed=bookingInput.safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  // Accept late offline submissions and show them as overdue.
  const {clientId,operator,bus,passengers,meals,eta}=parsed.data;
  const companyId=outlet.companyId;
  const data={companyId,outletId,staffId:id,clientId,operator,bus,passengers,meals,eta,originalEta:eta};
  try{const created=await db.booking.create({data,select:visible});return res.status(201).json(created)}
  catch(error){
    if(!(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'))throw error;
    const old=await db.booking.findUniqueOrThrow({where:{companyId_clientId:{companyId,clientId}}});
    if(old.outletId!==outletId||old.staffId!==id||old.operator!==operator||old.bus!==bus||
       old.passengers!==passengers||old.meals!==meals||old.originalEta.getTime()!==Date.parse(eta))
      return res.sendStatus(409);
    return res.json({clientId,status:old.status});
  }
});
api.post(bookings+'/:clientId',async(req,res)=>{
  const {role,outletId}=res.locals.user;
  if(req.params.id!==outletId)return res.sendStatus(404);
  if(!access(role))return res.sendStatus(403);
  const change=z.object({revision:z.number().int().nonnegative(),status:z.enum(['ARRIVED','CANCELLED','EXPECTED']),
    eta:z.iso.datetime().optional()}).strict().safeParse(req.body);
  if(!change.success)return res.sendStatus(400);
  const {status,eta,revision}=change.data;
  if((status==='EXPECTED')!==!!eta||(eta&&Date.parse(eta)<=Date.now()))return res.sendStatus(400);
  if(typeof req.params.clientId!=="string")return res.sendStatus(400);
  const key={outletId,clientId:req.params.clientId};
  const result=await db.booking.updateMany({where:{...key,status:'EXPECTED',revision},
    data:{status,eta,revision:{increment:1}}});
  if(result.count)return res.sendStatus(204);
  res.sendStatus(await db.booking.count({where:key})?409:404);
});
