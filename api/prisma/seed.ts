import {db,hashPin} from '../src/db.js';
import { randomInt } from 'node:crypto';
const staging = process.argv.includes('--staging');
const {RENDER, RENDER_SERVICE_ID, NODE_ENV, TT_CAPTAIN_PIN, TT_KITCHEN_PIN} = process.env;
// Optional staging-only PINs in Main, Chai, Halwai, Cashier, Manager order.
const review = staging ? process.env.TT_REVIEW_PINS : undefined;
const pins = review?.split(',') ?? [];
if (staging) {
  if (review !== undefined && (pins.length !== 5 || !pins.every(p => /^[1-9]\d{3}$/.test(p)) ||
      !TT_CAPTAIN_PIN || !TT_KITCHEN_PIN || new Set([...pins, TT_CAPTAIN_PIN, TT_KITCHEN_PIN]).size !== 7))
    throw Error('Expected five distinct private reviewer PINs');
  if (RENDER_SERVICE_ID !== 'srv-dcolabcipgvc73fsmrc0') throw Error('Wrong staging service');
  if (!TT_CAPTAIN_PIN && !TT_KITCHEN_PIN) {
    console.log('Staging setup disabled');
    process.exit(0);
  }
  if (![TT_CAPTAIN_PIN, TT_KITCHEN_PIN].every(pin => /^\d{4}$/.test(pin ?? '')) ||
      TT_CAPTAIN_PIN === TT_KITCHEN_PIN) throw Error('Expected two distinct four-digit demo PINs');
} else if (RENDER || NODE_ENV === 'production') {
  throw Error('Local demo only');
} else {
  const local=new URL(process.env.DATABASE_URL!);
  if(!['localhost','127.0.0.1','[::1]'].includes(local.hostname)||local.searchParams.has('host'))
    throw Error('Reviewer setup requires a local database');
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

// Extend only the synthetic outlet. Reruns preserve PINs, disabled users,
// existing orders and any stock changes made during a walkthrough.
if(!staging || review){
  const outletId='demo';
  const outlet=await db.outlet.findUniqueOrThrow({where:{id:outletId}});
  if(outlet.companyId!=='demo'||outlet.name!=='Demo Dhaba')throw Error('Unexpected demo outlet');
  const roles=[
    ['demo-manager','SHIFT_MANAGER',null],
    ['demo-cashier','CASHIER',null],
    ['demo-viewer','VIEWER',null],
    ['demo-admin','ADMIN',null],
    ['demo-drinks','KITCHEN','demo-chai'],
    ['demo-sweets','KITCHEN','demo-halwai'],
    ['demo-main','KITCHEN','demo-main-station']
  ] as const;
  const restricted = new Map([
    ['demo-main',pins[0]], ['demo-drinks',pins[1]], ['demo-sweets',pins[2]],
    ['demo-cashier',pins[3]], ['demo-manager',pins[4]]
  ]);
  const created:string[]=[];
  await db.$transaction(async tx=>{
    await tx.station.createMany({data:[
      {id:'demo-main-station',name:'Main',outletId},
      {id:'demo-chai',name:'Chai',outletId},
      {id:'demo-halwai',name:'Halwai',outletId}
    ],skipDuplicates:true});
    const stationCount=await tx.station.count({where:{outletId,id:{in:['demo-main-station','demo-chai','demo-halwai']}}});
    if(stationCount!==3)throw Error('Unexpected station');
    await tx.item.createMany({data:[
      {id:'demo-thali',name:'Dhaba Thali',hindi:'ढाबा थाली',category:'Thali',pricePaise:28000},
      {id:'demo-lassi',name:'Sweet Lassi',hindi:'मीठी लस्सी',category:'Drinks',pricePaise:8000},
      {id:'demo-sweet',name:'Gulab Jamun',hindi:'गुलाब जामुन',category:'Sweet',pricePaise:5000},
      {id:'demo-water',name:'Water',hindi:'पानी',category:'MRP Items',pricePaise:2000,mrpPaise:2000}
    ].map(item=>({...item,stationId:item.id==='demo-lassi'?'demo-chai':item.id==='demo-sweet'?'demo-halwai':'demo-main-station'})),skipDuplicates:true});
    if(!staging)await tx.operator.createMany({data:[
      {outletId,key:'demo-cash',name:'Demo Express',route:'Training',deal:'Menu rate',payment:'Cash'},
      {outletId,key:'demo-monthly',name:'Demo Monthly',route:'Training',deal:'Rs 180 thali per pax, driver+cleaner free',payment:'Monthly'}
    ],skipDuplicates:true});
    for(const [id,role,stationId] of roles){
      if(staging && !restricted.has(id))continue;
      const existing=await tx.staff.findUnique({where:{id}});
      if(existing){
        if(staging && (existing.outletId!==outletId || existing.role!==role || existing.stationId!==stationId))
          throw Error('Unexpected reviewer account');
        continue;
      }
      const code=staging ? restricted.get(id)! : pin();
      await tx.staff.create({data:{id,role,stationId,outletId,pinHash:await hashPin(code)}});
      if(!staging)created.push(id+' '+code);
    }
  },{timeout:15000});
  if(created.length)console.log('Local demo only. Save new PINs privately.\n'+created.join('\n'));
}
await db.$disconnect();
