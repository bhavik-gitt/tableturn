import '../menu.js';
import {z} from 'zod';
import {Prisma} from '@prisma/client';
import {api} from '../auth/routes.js';
import {db} from '../../db.js';
const input=z.object({
  clientId:z.string().uuid(),tableNo:z.number().int().min(1).max(60),
  lines:z.array(z.object({itemId:z.string().max(80),qty:z.number().int().min(1).max(99)})).min(1).max(50)
});
export function rate(item:{pricePaise:number,acPaise:number|null,category:string,mrpPaise:number|null},outlet:string,table:number){
  if(item.mrpPaise!==null)return item.mrpPaise;
  if(table<=40)return item.pricePaise;
  const extra=/^murthal$/i.test(outlet.trim())&&item.category.toLowerCase()==='curry'?1000:0;
  return (item.acPaise??item.pricePaise)+extra;
}
api.get('/outlets/:id/menu',async(req,res)=>{
  if(!['ADMIN','CASHIER','CAPTAIN','SHIFT_MANAGER'].includes(res.locals.user.role))return res.sendStatus(403);
  if(req.params.id!==res.locals.user.outletId)return res.sendStatus(404);
  const table=Number(req.query.tableNo??1);
  if(!Number.isInteger(table)||table<1||table>60)return res.sendStatus(400);
  const outlet=res.locals.user.outlet.name;
  const items=await db.item.findMany({where:{active:true,station:{outletId:req.params.id}},orderBy:{pricePaise:'asc'}});
  res.json(items.map(item=>({...item,pricePaise:rate(item,outlet,table),acPaise:rate(item,outlet,41)})));
});
api.get('/orders/:id',async(req,res)=>{
  if(!['CAPTAIN','CASHIER','SHIFT_MANAGER','ADMIN'].includes(res.locals.user.role))return res.sendStatus(403);
  const order=await db.ticket.findFirst({where:{id:req.params.id,outletId:res.locals.user.outletId}});
  if(!order)return res.sendStatus(404);
  res.json({...order,status:'SENT'});
});
api.post('/orders',async(req,res)=>{
  const {outletId,id:staffId,role}=res.locals.user;
  if(role!=='CAPTAIN')return res.sendStatus(403);
  const parsed=input.safeParse(req.body);
  if(!parsed.success)return res.sendStatus(400);
  const {clientId,tableNo,lines}=parsed.data;
  // Acknowledgements can be lost before prices or availability change.
  const previous=await db.ticket.findUnique({where:{outletId_clientId:{outletId,clientId}}});
  if(previous)return replay(previous);
  const items=await db.item.findMany({where:{active:true,id:{in:lines.map(l=>l.itemId)},station:{outletId}}});
  if(items.length!==lines.length)return res.sendStatus(404);
  const stationId=items[0].stationId;
  if(items.some(i=>i.stationId!==stationId))return res.sendStatus(422);
  const detail=lines.map(l=>{
    const item=items.find(i=>i.id===l.itemId)!;
    return {...item,qty:l.qty,pricePaise:rate(item,res.locals.user.outlet.name,tableNo)};
  });
  const totalPaise=detail.reduce((a,l)=>a+l.qty*l.pricePaise,0);
  if(totalPaise>2147483647)return res.sendStatus(422);
  try{
    const order=await db.ticket.create({data:{outletId,staffId,clientId,stationId,tableNo,lines:detail,totalPaise}});
    req.app.get('io')?.to(stationId).emit('ticketsChanged');
    res.status(201).json(order);
  }catch(err){
    if(!(err instanceof Prisma.PrismaClientKnownRequestError && err.code==='P2002'))throw err;
    const old=await db.ticket.findUniqueOrThrow({where:{outletId_clientId:{outletId,clientId}}});
    return replay(old);
  }
  function replay(old:Prisma.TicketGetPayload<{}>){
    const saved=old.lines as typeof detail;
    if(old.staffId!==staffId||old.tableNo!==tableNo||saved.length!==lines.length||
      saved.some((l,i)=>l.id!==lines[i].itemId||l.qty!==lines[i].qty))return res.sendStatus(409);
    res.json(old);
  }
});
api.get('/kitchen/tickets',async(req,res)=>{
  const {role,outletId,stationId}=res.locals.user;
  if(role!=='KITCHEN')return res.sendStatus(403);
  if(!stationId||req.query.station!==stationId)return res.sendStatus(404);
  res.json(await db.ticket.findMany({where:{outletId,stationId},orderBy:[{createdAt:'asc'},{id:'asc'}]}));
});
