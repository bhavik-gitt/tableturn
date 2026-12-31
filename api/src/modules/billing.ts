import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {db} from '../db.js';
import {api} from './auth/routes.js';

export async function lockTable(tx:Prisma.TransactionClient,outlet:string,no:number){
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${outlet},${no}::bigint))`;
}
const groups='/outlets/:id/groups';
const seats=z.array(z.number().int().min(1).max(60)).min(1).max(60)
  .refine(a=>new Set(a).size===a.length).transform(a=>a.sort((x,y)=>x-y));
const count=z.number().int().min(0).max(9999);
const arrival=z.object({key:z.string().min(1),vehicle:z.string().trim().toUpperCase().regex(/^[A-Z0-9 -]{2,32}$/)
  .transform(s=>s.replace(/[- ]/g,'')).refine(s=>s.length>=2),
  passengers:count.min(1),drivers:count,cleaners:count,tables:seats}).strict();
const standard=(g:{deal:string,terms:string})=>/^menu rate$/i.test(g.deal.trim())&&/^cash$/i.test(g.terms.trim());
// A quote never creates a payment or changes the original order lines.
const quoteLine=z.object({name:z.string(),category:z.string(),qty:z.number().int().positive(),
  pricePaise:z.number().int().nonnegative()});
function monthlyPreview(g:{deal:string,terms:string,passengers:number,drivers:number,cleaners:number,
  tickets:{status:string,lines:unknown}[]}){
  if(!/^rs 180 thali per pax, driver\+cleaner free$/i.test(g.deal.trim())||
     !/^monthly$/i.test(g.terms.trim())||!g.tickets.length)return null;
  if(g.tickets.some(t=>t.status!=='SERVED'))return {hold:'Serve every round to preview the deal.'};
  let meals=0,drivers=0,cleaners=0,extrasPaise=0;
  const extras=[];
  for(const ticket of g.tickets){
    const parsed=z.array(quoteLine).safeParse(ticket.lines);
    if(!parsed.success)return {hold:'Check incomplete order lines.'};
    for(const line of parsed.data){
      const name=line.name.trim().toLowerCase();
      if(line.category.trim().toLowerCase()==='thali'||/thali|थाली/.test(name)){
        if(name==='dhaba thali')meals+=line.qty;
        else if(name==='driver thali')drivers+=line.qty;
        else if(name==='cleaner thali')cleaners+=line.qty;
        else return {hold:'Confirm which thalis qualify.'};
      }else{
        extras.push(line);
        extrasPaise+=line.pricePaise*line.qty;
      }
    }
  }
  if(meals!==g.passengers||drivers>g.drivers||cleaners>g.cleaners)
    return {hold:'Check passenger and crew quantities before pricing.'};
  const mealsPaise=18000*meals;
  if(!Number.isSafeInteger(mealsPaise+extrasPaise))return {hold:'Check the order total.'};
  return {drivers,cleaners,mealsPaise,extrasPaise,extras,totalPaise:mealsPaise+extrasPaise};
}
api.use(groups,(req,res,next)=>{
  if(req.params.id!==res.locals.user.outletId)return res.sendStatus(404);
  next();
});
api.get(groups+'/tables',async(_req,res)=>{
  const {role,outletId,tableNo}=res.locals.user;
  const guest=role==='GUEST';
  if(!guest&&!['SHIFT_MANAGER','CAPTAIN','CASHIER'].includes(role))return res.sendStatus(403);
  const active=await db.busGroup.findMany({where:{outletId,closedAt:null,...(guest?{tables:{has:tableNo}}:{})},
    select:{id:true,tables:true,vehicle:true}});
  res.json(active.flatMap(g=>(guest?[tableNo]:g.tables).map(no=>({no,id:g.id,...(guest?{}:{vehicle:g.vehicle})}))));
});
api.get(groups,async(_req,res)=>{
  const {role,outletId}=res.locals.user;
  if(!['SHIFT_MANAGER','CASHIER'].includes(role))return res.sendStatus(403);
  const operators=role==='SHIFT_MANAGER'?await db.operator.findMany({where:{outletId},select:{key:true,name:true,deal:true,payment:true}}):[];
  const rows=await db.busGroup.findMany({where:{outletId,closedAt:null},orderBy:{arrivedAt:'asc'},
    include:{tickets:{where:{status:{not:'CANCELLED'}},select:{id:true,tableNo:true,status:true,totalPaise:true,lines:true}}}});
  const now=Date.now();
  res.json({operators,rows:rows.map(g=>({...g,preview:monthlyPreview(g),standard:standard(g),minutes:Math.floor((now-g.arrivedAt.getTime())/60000)}))});
});
async function free(tx:Prisma.TransactionClient,outletId:string,tables:number[]){
  for(const t of tables)await lockTable(tx,outletId,t);
  return !await tx.busGroup.count({where:{outletId,closedAt:null,tables:{hasSome:tables}}})&&
    !await tx.ticket.count({where:{outletId,billId:null,status:{not:'CANCELLED'},tableNo:{in:tables}}});
}
api.post(groups,async(req,res)=>{
  const {role,outletId,id:staffId}=res.locals.user;
  if(role!=='SHIFT_MANAGER')return res.sendStatus(403);
  const body=arrival.safeParse(req.body);
  if(!body.success)return res.sendStatus(400);
  const {key,...data}=body.data;
  const op=await db.operator.findUnique({where:{outletId_key:{outletId,key}}});
  if(!op)return res.sendStatus(404);
  try{
    const group=await db.$transaction(async tx=>{
      if(!await free(tx,outletId,data.tables))return null;
      return tx.busGroup.create({data:{...data,operator:op.name,deal:op.deal,terms:op.payment,outletId,staffId}});
    });
    if(!group)return res.sendStatus(409);
    res.status(201).json(group);
  }catch(err){
    if(err instanceof Prisma.PrismaClientKnownRequestError&&err.code==='P2002')return res.sendStatus(409);
    throw err;
  }
});
async function lockedGroup(tx:Prisma.TransactionClient,outletId:string,id:string){
  await tx.$queryRaw`SELECT id FROM "BusGroup" WHERE id=${id} AND "outletId"=${outletId} FOR UPDATE`;
  return tx.busGroup.findFirst({where:{id,outletId}});
}
api.post(groups+'/:group/tables',async(req,res)=>{
  const {role,outletId}=res.locals.user;
  if(role!=='SHIFT_MANAGER')return res.sendStatus(403);
  const parsed=z.union([z.object({tables:seats}).strict(),z.object({cancelEmpty:z.literal(true)}).strict()]).safeParse(req.body);
  const id=req.params.group;
  if(!parsed.success||typeof id!=='string')return res.sendStatus(400);
  const body=parsed.data;
  const code=await db.$transaction(async tx=>{
    const g=await lockedGroup(tx,outletId,id);
    if(!g||g.closedAt)return 404;
    if('tables' in body){
      if(!await free(tx,outletId,body.tables))return 409;
      await tx.busGroup.update({where:{id},data:{tables:[...g.tables,...body.tables].sort((a,b)=>a-b)}});
    }else{
      for(const no of g.tables)await lockTable(tx,outletId,no);
      if(await tx.ticket.count({where:{outletId,groupId:id,status:{not:'CANCELLED'}}}))return 409;
      await tx.busGroup.update({where:{id},data:{closedAt:new Date()}});
    }
    return 204;
  });
  res.sendStatus(code);
});

const base='/outlets/:id/bills';
const input=z.object({groupId:z.string().uuid().optional(),clientId:z.string().uuid(),tableNo:z.number().int().min(1).max(60),
  payment:z.enum(['CASH','CARD','UPI']),tickets:z.array(z.string().min(1)).min(1)}).strict();
api.use(base,(req,res,next)=>{
  const {role,outletId}=res.locals.user;
  if(outletId!==req.params.id)return res.sendStatus(404);
  if(role!=='CASHIER')return res.sendStatus(403);
  next();
});
api.get(base,async(req,res)=>{
  const {outletId}=res.locals.user;
  const tableNo=Number(req.query.tableNo);
  if(!Number.isInteger(tableNo)||tableNo<1||tableNo>60)return res.sendStatus(400);
  const [rounds,history]=await db.$transaction([
    db.ticket.findMany({where:{outletId,tableNo,billId:null,groupId:null,status:{not:'CANCELLED'}},orderBy:{createdAt:'asc'},
      select:{id:true,lines:true,totalPaise:true,status:true}}),
    db.bill.findMany({where:{outletId,OR:[{tableNo},{group:{tables:{has:tableNo}}}]},orderBy:{createdAt:'desc'},take:20,include:{reversal:true,group:true}})
  ],{isolationLevel:'RepeatableRead'});
  res.json({rounds,history});
});
api.post(base,async(req,res)=>{
  const parsed=input.safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  const {outletId,id:staffId}=res.locals.user;
  const {payment,tableNo,tickets,clientId,groupId=null}=parsed.data;
  const ids=new Set(tickets);
  if(ids.size!==tickets.length)return res.sendStatus(400);
  const result=await db.$transaction(async tx=>{
    const group=groupId?await lockedGroup(tx,outletId,groupId):null;
    if(groupId&&(!group||group.tables[0]!==tableNo||!standard(group)||payment!=='CASH'))return null;
    for(const no of group?.tables??[tableNo])await lockTable(tx,outletId,no);
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${outletId}),hashtext(${clientId}))`;
    const old=await tx.bill.findUnique({where:{outletId_clientId:{outletId,clientId}},include:{rounds:{select:{id:true}}}});
    if(old)return old.groupId===groupId&&old.staffId===staffId&&old.tableNo===tableNo&&old.payment===payment&&
      old.rounds.length===ids.size&&old.rounds.every(r=>ids.has(r.id))?{id:old.id,code:200}:null;
    if(group?.closedAt)return null;
    const scope={outletId,groupId,billId:null,status:{not:'CANCELLED'},...(group?{}:{tableNo})};
    const rounds=await tx.ticket.findMany({where:scope,orderBy:{createdAt:'asc'}});
    if(rounds.length!==ids.size||rounds.some(r=>!ids.has(r.id)||r.status!=='SERVED'))return null;
    const totalPaise=rounds.reduce((sum,r)=>sum+r.totalPaise,0);
    if(totalPaise>2147483647)return null;
    const snapshot=rounds.map(r=>({id:r.id,tableNo:r.tableNo,lines:r.lines,totalPaise:r.totalPaise}));
    const bill=await tx.bill.create({data:{groupId,staffId,outletId,clientId,tableNo,payment,totalPaise,snapshot,createdAt:new Date()}});
    const changed=await tx.ticket.updateMany({where:{...scope,id:{in:tickets}},data:{billId:bill.id}});
    if(changed.count!==ids.size)throw Error('Table changed');
    if(group)await tx.busGroup.update({where:{id:group.id},data:{closedAt:bill.createdAt}});
    return {code:201,id:bill.id};
  });
  if(!result)return res.sendStatus(409);
  res.status(result.code).json({id:result.id});
});
api.post(base+'/:bill/reverse',async(req,res)=>{
  const {outletId,id:staffId}=res.locals.user;
  const reason=z.string().trim().min(1).max(300).safeParse(req.body?.reason);
  if(!reason.success||typeof req.params.bill!=='string')return res.sendStatus(400);
  const billId=req.params.bill;
  if(!await db.bill.findFirst({where:{id:billId,outletId}}))return res.sendStatus(404);
  const created=await db.reversal.createMany({data:[{outletId,billId,staffId,reason:reason.data}],skipDuplicates:true});
  if(!created.count)return res.sendStatus(409);
  res.status(201).json({billId});
});

const hour=3600000;
export function period(date:string,shift:string){
  const index=['06','14','22'].indexOf(shift);
  const start=Date.parse(date+'T06:00:00+05:30')+Math.max(0,index)*8*hour;
  return {gte:new Date(start),lt:new Date(start+(index<0?24:8)*hour)};
}
api.get('/reports/day',async(req,res)=>{
  const user=res.locals.user;
  if(!['ADMIN','VIEWER','SHIFT_MANAGER'].includes(user.role))return res.sendStatus(403);
  const params=z.object({date:z.iso.date(),outletId:z.string().min(1),shift:z.enum(['day','06','14','22']).default('day')}).safeParse(req.query);
  if(!params.success)return res.sendStatus(400);
  const {date,shift,outletId}=params.data;
  const group=outletId==='all';
  if(user.role==='SHIFT_MANAGER'&&outletId!==user.outletId)return res.sendStatus(404);
  const outlets=await db.outlet.findMany({where:{companyId:user.outlet.companyId,...(group?{}:{id:outletId})},
    select:{id:true,name:true},orderBy:{id:'asc'}});
  if(!outlets.length)return res.sendStatus(404);
  const createdAt=period(date,shift);
  if(createdAt.lt.getTime()>Date.now())return res.status(409).json({error:'Period is still open'});
  const where={outletId:{in:outlets.map(o=>o.id)},createdAt};
  const fields={id:true,group:{select:{vehicle:true}},payment:true,totalPaise:true,tableNo:true};
  const [sales,refunds]=await db.$transaction([
    db.bill.findMany({where,select:{...fields,createdAt:true,outletId:true}}),
    db.reversal.findMany({where,select:{outletId:true,createdAt:true,reason:true,bill:{select:fields}}})
  ],{isolationLevel:'RepeatableRead'});
  // A later reversal is a separate negative entry in its own period.
  const entries=[...sales.map(s=>({...s,kind:'Sale'})),...refunds.map(r=>({...r.bill,outletId:r.outletId,
    createdAt:r.createdAt,totalPaise:-r.bill.totalPaise,kind:'Reversal',reason:r.reason}))]
    .sort((a,b)=>a.createdAt.getTime()-b.createdAt.getTime());
  function summary(rows:typeof entries){
    let gross=0,reversed=0;
    const payments:Record<string,number>={CASH:0,CARD:0,UPI:0};
    for(const r of rows){
      if(r.kind==='Sale')gross+=r.totalPaise;else reversed-=r.totalPaise;
      payments[r.payment]+=r.totalPaise;
    }
    return {gross,reversed,net:gross-reversed,payments};
  }
  res.json({date,shift,totals:summary(entries),outlets:outlets.map(o=>({...o,...summary(entries.filter(e=>e.outletId===o.id))})),entries});
});
