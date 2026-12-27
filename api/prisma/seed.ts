import {db,hashPin} from '../src/db.js';
import { randomInt } from 'node:crypto';
const staging = process.argv.includes('--staging');
const {RENDER, RENDER_SERVICE_ID, NODE_ENV, TT_CAPTAIN_PIN, TT_KITCHEN_PIN} = process.env;
if (staging) {
  if (RENDER_SERVICE_ID !== 'srv-dcolabcipgvc73fsmrc0') throw Error('Wrong staging service');
  if (!TT_CAPTAIN_PIN && !TT_KITCHEN_PIN) {
    console.log('Staging setup disabled');
    process.exit(0);
  }
  if (![TT_CAPTAIN_PIN, TT_KITCHEN_PIN].every(pin => /^\d{4}$/.test(pin ?? '')) ||
      TT_CAPTAIN_PIN === TT_KITCHEN_PIN) throw Error('Expected two distinct four-digit demo PINs');
} else if (RENDER || NODE_ENV === 'production') {
  throw Error('Local demo only');
}
const pin = () => String(randomInt(1000,10000));
for (const key of staging ? ['demo'] : ['demo','other']) {
  const captain = staging ? TT_CAPTAIN_PIN! : pin();
  const kitchen = staging ? TT_KITCHEN_PIN! : pin();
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
  if(!staging && key==='demo') console.log('Save locally. PINs shown once. demo-captain',captain,'demo-kitchen',kitchen);
}
await db.$disconnect();
