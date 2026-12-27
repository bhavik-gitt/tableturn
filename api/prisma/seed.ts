import {db,hashPin} from '../src/db.js';
import { randomInt } from 'node:crypto';
if(process.env.NODE_ENV==='production') throw Error('Local demo only');
for(const key of ['demo','other']){
  const pin=()=>String(randomInt(1000,10000));
  const captain=pin(), kitchen=pin();
  if(await db.company.findUnique({where:{id:key}})) continue;
  await db.$transaction(async tx=>{
    await tx.company.create({data:{id:key,name:key,outlets:{create:{id:key,name:key==='demo'?'Demo Dhaba':'Test outlet'}}}});
    await tx.station.create({data:{id:key+'-oven',outletId:key,name:'Tandoor',menu:{create:[
      {id:key+'-roti',name:'Tandoori roti',hindi:'तंदूरी रोटी',pricePaise:2000},
      {id:key+'-naan',name:'Butter naan',hindi:'बटर नान',pricePaise:4500},
      {id:key+'-kulcha',name:'Kulcha',hindi:'कुलचा',pricePaise:5000}
    ]}}});
    await tx.staff.createMany({data:[
      {id:key+'-captain',role:'CAPTAIN',outletId:key,pinHash:await hashPin(captain)},
      {id:key+'-kitchen',role:'KITCHEN',outletId:key,stationId:key+'-oven',pinHash:await hashPin(kitchen)}
    ]});
  });
  if(key==='demo') console.log('Save locally. PINs shown once. demo-captain',captain,'demo-kitchen',kitchen);
}
await db.$disconnect();
