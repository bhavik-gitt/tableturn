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
  if(!user||!await valid(pin,user.pinHash))return res.sendStatus(401);
  const token=randomBytes(32).toString('hex');
  await db.session.create({data:{digest:digest(token),staffId:id,expires:new Date(Date.now()+8*3600000)}});
  res.json({token,user:(await session(token))?.staff});
});
api.use(['/auth/logout','/outlets','/orders','/kitchen'],async(req,res,next)=>{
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
