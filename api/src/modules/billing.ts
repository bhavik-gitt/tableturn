import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {db} from '../db.js';
import {api} from './auth/routes.js';

export async function lockTable(tx:Prisma.TransactionClient,outlet:string,no:number){
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${outlet},${no}::bigint))`;
}
const base='/outlets/:id/bills';
const input=z.object({clientId:z.string().uuid(),tableNo:z.number().int().min(1).max(60),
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
    db.ticket.findMany({where:{outletId,tableNo,billId:null},orderBy:{createdAt:'asc'},
      select:{id:true,lines:true,totalPaise:true,status:true}}),
    db.bill.findMany({where:{outletId,tableNo},orderBy:{createdAt:'desc'},take:20,include:{reversal:true}})
  ],{isolationLevel:'RepeatableRead'});
  res.json({rounds,history});
});
api.post(base,async(req,res)=>{
  const parsed=input.safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  const {outletId,id:staffId}=res.locals.user;
  const {payment,tableNo,tickets,clientId}=parsed.data;
  const ids=new Set(tickets);
  if(ids.size!==tickets.length)return res.sendStatus(400);
  const result=await db.$transaction(async tx=>{
    await lockTable(tx,outletId,tableNo);
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${outletId}),hashtext(${clientId}))`;
    const old=await tx.bill.findUnique({where:{outletId_clientId:{outletId,clientId}},include:{rounds:{select:{id:true}}}});
    if(old)return old.staffId===staffId&&old.tableNo===tableNo&&old.payment===payment&&
      old.rounds.length===ids.size&&old.rounds.every(r=>ids.has(r.id))?{id:old.id,code:200}:null;
    const rounds=await tx.ticket.findMany({where:{outletId,tableNo,billId:null},orderBy:{createdAt:'asc'}});
    if(rounds.length!==ids.size||rounds.some(r=>!ids.has(r.id)||r.status!=='SERVED'))return null;
    const totalPaise=rounds.reduce((sum,r)=>sum+r.totalPaise,0);
    if(totalPaise>2147483647)return null;
    const snapshot=rounds.map(r=>({id:r.id,lines:r.lines,totalPaise:r.totalPaise}));
    const bill=await tx.bill.create({data:{staffId,outletId,clientId,tableNo,payment,totalPaise,snapshot,createdAt:new Date()}});
    const changed=await tx.ticket.updateMany({where:{outletId,tableNo,billId:null,id:{in:tickets}},data:{billId:bill.id}});
    if(changed.count!==ids.size)throw Error('Table changed');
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
  const fields={id:true,payment:true,totalPaise:true,tableNo:true};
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
