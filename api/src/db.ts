import { PrismaClient } from '@prisma/client';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
export const db = new PrismaClient();
const derive = promisify(scrypt);
export async function hashPin(pin:string, salt=randomBytes(16).toString('hex')) {
  const key = await derive(pin,salt,32) as Buffer;
  return salt + '.' + key.toString('hex');
}
export async function valid(pin:string, saved:string) {
  return timingSafeEqual(Buffer.from(await hashPin(pin,saved.split('.')[0])), Buffer.from(saved));
}
export const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
export async function session(token:string) {
  return db.session.findFirst({where:{staff:{active:true},digest:digest(token),expires:{gt:new Date()}},
    include:{staff:{select:{id:true,role:true,outletId:true,stationId:true,station:{select:{name:true}},outlet:{select:{name:true,companyId:true}}}}}});
}
