import {Router} from 'express';
import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import {db,valid,session,digest} from '../../db.js';
export const api=Router();
const attempts=new Map<string,number>();
setInterval(()=>attempts.clear(),300000).unref();
api.use((_req,res,next)=>{res.set('Cache-Control','no-store');next()});
api.post('/auth/login',async(req,res)=>{
  const input=z.object({id:z.string().min(1).max(60),pin:z.string().regex(/^\d{4}$/)}).safeParse(req.body);
  if(!input.success)return res.sendStatus(400);
  const {id,pin}=input.data;
  for(const [key,max] of [['staff:'+id,5],['ip:'+req.ip,60]] as const){
    const n=(attempts.get(key)||0)+1;
    if(n>max)return res.sendStatus(429);
    attempts.set(key,n);
  }
  const user=await db.staff.findUnique({where:{id}});
  if(!user?.active||!await valid(pin,user.pinHash))return res.sendStatus(401);
  const token=randomBytes(32).toString('hex');
  await db.session.create({data:{digest:digest(token),staffId:id,expires:new Date(Date.now()+8*3600000)}});
  const current=await session(token);
  if(!current)return res.sendStatus(401);
  res.json({token,user:current.staff});
});
// Guest links authorize only menu reads and order placement for one table.
api.use(['/table','/outlets','/orders'],async(req,res,next)=>{
  const token=req.get('authorization')?.match(/^Bearer (table_[a-f0-9]{64})$/)?.[1];
  if(!token)return next();
  const link=await db.tableLink.findFirst({where:{digest:digest(token),expires:{gt:new Date()},staff:{active:true}},
    include:{staff:{select:{outlet:{select:{name:true}}}}}});
  if(!link)return res.sendStatus(401);
  res.locals.user={role:'GUEST',id:link.staffId,outletId:link.outletId,tableNo:link.tableNo,outlet:link.staff.outlet};
  next();
});
api.get('/table',(_req,res)=>{
  const user=res.locals.user;
  if(!user)return res.sendStatus(401);
  res.json({...user,id:'table-'+user.tableNo});
});
api.use(['/reports','/staff','/auth/logout','/outlets','/orders','/kitchen'],async(req,res,next)=>{
  if(res.locals.user?.role==='GUEST')return next();
  const current=await session(req.get('authorization')?.match(/^Bearer (.+)$/)?.[1]||'');
  if(!current)return res.sendStatus(401);
  res.locals.user=current.staff;
  res.locals.digest=current.digest;
  next();
});
api.post('/auth/logout',async(_req,res)=>{
  await db.session.deleteMany({where:{digest:res.locals.digest}});
  res.sendStatus(204);
});

api.use('/staff',(_req,res,next)=>{
  if(res.locals.user.role!=='ADMIN')return res.sendStatus(403);
  next();
});
api.get('/staff',async(_req,res)=>{
  res.json(await db.staff.findMany({
    where:{outletId:res.locals.user.outletId},
    select:{id:true,role:true,active:true,stationId:true},
    orderBy:{id:'asc'}
  }));
});
api.post('/staff/:id/disable',async(req,res)=>{
  const {id,outletId}=res.locals.user;
  if(req.params.id===id)return res.sendStatus(409);
  const disabled=await db.$transaction(async tx=>{
    const result=await tx.staff.updateMany({where:{id:req.params.id,outletId},data:{active:false}});
    if(!result.count)return false;
    await tx.session.deleteMany({where:{staffId:req.params.id}});
    return true;
  });
  if(!disabled)return res.sendStatus(404);
  req.app.get('io')?.in('staff:'+req.params.id).disconnectSockets(true);
  res.sendStatus(204);
});
