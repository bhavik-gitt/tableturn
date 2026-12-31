import type {Prisma} from '@prisma/client';
import express from 'express';
import {createHash} from 'node:crypto';
import {Queue,Worker} from 'bullmq';
import readExcel from 'read-excel-file/node';
import {api} from './auth/routes.js';
import {db,session} from '../db.js';

import {Unzip,UnzipInflate,zipSync,strFromU8,strToU8} from 'fflate';

// The supplied workbook uses empty inline strings for missing remarks.
// Normalize only the in-memory XML and bound the expanded data before parsing.
function normalizeWorkbook(bytes:Buffer){
  const parts:Record<string,Uint8Array>=Object.create(null);
  let expanded=0,entries=0,finished=0;
  const archive=new Unzip(file=>{
    if(++entries>128||file.name.includes('..'))throw Error('Invalid workbook archive');
    const chunks:Uint8Array[]=[];
    file.ondata=(err,data,last)=>{
      if(err)throw err;
      expanded+=data.length;
      if(expanded>8*1024*1024)throw Error('Workbook too large');
      chunks.push(data);
      if(!last)return;
      finished++;
      if(!/^(xl\/|_rels\/|\[Content_Types\])/.test(file.name))return;
      const content=Buffer.concat(chunks);
      if(/^xl\/worksheets\/sheet\d+\.xml$/.test(file.name)){
        const xml=strFromU8(content).replace(/<c\b[^>]*\bt="inlineStr"\s*(?:\/>|>\s*<\/c>)/g,'');
        if(/<f[\s>]/.test(xml))throw Error('Supply values only');
        parts[file.name]=strToU8(xml);
      }else parts[file.name]=content;
    };
    file.start();
  });
  archive.register(UnzipInflate);
  for(let i=0;i<bytes.length;i+=2048)archive.push(bytes.subarray(i,i+2048),i+2048>=bytes.length);
  if(!entries||entries!==finished)throw Error('Incomplete workbook');
  return Buffer.from(zipSync(parts,{level:0}));
}

const clean=(x:unknown)=>String(x??'').trim().replace(/\s+/g,' ');
const norm=(x:unknown)=>clean(x).toLowerCase();
function money(value:unknown){
  const v=clean(value).replace(/\s*\/-$/,'');
  if(!/^\d{1,6}(\.\d{1,2})?$/.test(v))return null;
  return Math.round(Number(v)*100);
}
const translations:Record<string,string>={
 'kulhad chai':'कुल्हड़ चाय','paneer butter masala':'पनीर बटर मसाला','dal makhani':'दाल मखनी',
 'mix pakora':'मिक्स पकोड़ा','amritsari kulcha':'अमृतसरी कुलचा','mix veg':'मिक्स वेज',
 'white butter (extra)':'अतिरिक्त सफेद मक्खन','pyaaz paratha':'प्याज़ पराठा','lassi salted':'नमकीन लस्सी',
 'dhaba thali':'ढाबा थाली','curd bowl':'दही','papad':'पापड़','tea':'चाय','gobhi paratha':'गोभी पराठा',
 'coffee':'कॉफी','green salad':'हरा सलाद','paneer paratha':'पनीर पराठा','gulab jamun':'गुलाब जामुन',
 'butter naan':'बटर नान','gajar halwa':'गाजर हलवा','shahi paneer':'शाही पनीर','dal tadka':'दाल तड़का',
 'missi roti':'मिस्सी रोटी','rajma':'राजमा','sarson ka saag':'सरसों का साग','special punjabi thali':'स्पेशल पंजाबी थाली',
 'mooli paratha':'मूली पराठा','veg biryani':'वेज बिरयानी','kadhai paneer':'कढ़ाई पनीर',
 'raita':'रायता','achaar':'अचार','driver thali':'ड्राइवर थाली','aloo paratha':'आलू पराठा',
 'kheer':'खीर','tandoori roti':'तंदूरी रोटी','sweet lassi':'मीठी लस्सी','lachha paratha':'लच्छा पराठा',
 'mineral water 1l':'मिनरल वाटर १ लीटर','mineral water 500ml':'मिनरल वाटर ५०० मिली',
 'chips packet':'चिप्स पैकेट','biscuit packet':'बिस्कुट पैकेट','juice tetra 200ml':'जूस २०० मिली',
 'cold drink 250ml':'कोल्ड ड्रिंक २५० मिली','cold drink 600ml':'कोल्ड ड्रिंक ६०० मिली'
};
function names(raw:string){
  const portion=/\bhalf\b/i.test(raw)?'Half':/\bfull\b/i.test(raw)?'Full':'Regular';
  const parts=raw.replace(/\s*\(?(?:half|full)\)?$/i,'').split('/').map(clean);
  const hi=parts.find(x=>/[\u0900-\u097f]/.test(x));
  const en=parts.find(x=>/[A-Za-z]/.test(x))||Object.keys(translations).find(x=>translations[x]===hi)||'';
  const hindi=hi||translations[norm(en)]||'';
  const name=en.replace(/\b\w+/g,x=>x[0].toUpperCase()+x.slice(1).toLowerCase());
  return {name,hindi,portion};
}
function duplicates(keys:string[]){
  const seen=new Set<string>(),duplicates=new Set<string>();
  for(const key of keys){if(seen.has(key))duplicates.add(key);seen.add(key)}
  return duplicates;
}
type Report={sheet:string,row:number,active?:boolean,reference:string,status:string,reason:string};
export async function analyse(bytes:Buffer,outletId:string,apply:boolean,tx?:Prisma.TransactionClient){
  const client=tx??db;
  const workbook=normalizeWorkbook(bytes);
  const sheet=async(name:string,headers:string)=>{
    const rows=await readExcel(workbook,{sheet:name});
    if(rows.length<2||rows.length>1001||rows[0].map(clean).join('|')!==headers)throw Error('Unexpected columns or row count');
    return rows.slice(1).map(row=>row.map(clean));
  };
  const menu=await sheet('MENU','CODE|ITEM|CATEGORY|RATE_OPEN|RATE_AC|BHATTI/STATION|REMARK|CHALU');
  const operators=await sheet('BUS_OPERATORS','OPERATOR|ROUTE|DEAL|PHONE|PAYMENT');
  const stations=await client.station.findMany({where:{outletId}});
  const codes=duplicates(menu.map(r=>norm(r[0])));
  const dishes=duplicates(menu.map(r=>norm(r[1])));
  const report:Report[]=[];
  const ready=apply?'loaded':'ready';
  const writes=[];
  for(const [index,row] of menu.entries()){
    const [code,raw,category,open,ac,station,remark,flag]=row;
    const {name,hindi,portion}=names(raw||'');
    const matches=stations.filter(s=>norm(s.name)===norm(station));
    const pricePaise=money(open),acPaise=money(ac);
    const printed=/\bMRP\s*[:₹]?\s*(\d+(?:\.\d{1,2})?)\b/i.exec(remark||'');
    const mrpPaise=money(printed?.[1]);
    const issues:string[]=[];
    if(!code||!raw||!category||!name||!hindi)issues.push('Check code, category or translation');
    if(codes.has(norm(code))||dishes.has(norm(raw)))issues.push('Duplicate code or dish');
    if(pricePaise===null||acPaise===null)issues.push('Missing or invalid rate');
    if((norm(category)==='mrp items'||/\bMRP\b/i.test(remark||''))&&
       (!mrpPaise||pricePaise!==mrpPaise||acPaise!==mrpPaise))issues.push('Verify printed MRP and both rates');
    if(matches.length!==1||norm(station)==='counter')issues.push('Confirm station mapping');
    if(!['y','n','band','closed'].includes(norm(flag)))issues.push('Unknown active flag');
    if(norm(name)==='driver thali')issues.push('Bus deal only');
    const active=norm(flag)==='y';
    const status=issues.length?'review':active?ready:'inactive';
    report.push({sheet:'MENU',active,row:index+2,reference:code||'',status,reason:issues.length?'Left out · '+issues.join(' · '):active?'Validated prices, names and station':'Retained as inactive per source flag'});
    if(!apply||issues.length||pricePaise===null||acPaise===null)continue;
    const id='menu-'+createHash('sha256').update(JSON.stringify([outletId,norm(code)])).digest('hex');
    const data={name,hindi,portion,category,sourceCode:code,pricePaise,acPaise,mrpPaise,active,stationId:matches[0].id};
    writes.push(client.item.upsert({where:{id},create:{id,...data},update:data}));
  }
  const seen=new Map<string,number>();
  for(const [index,row] of operators.entries()){
    const [name,route,deal,,payment]=row;
    const normalized=norm(name).replace(/[-\s]+/g,' ');
    const key=normalized==='shiv shakti travel'?'shiv shakti travels':normalized;
    const first=seen.get(key);
    const duplicate=first!==undefined&&key==='shiv shakti travels';
    const status=duplicate?'merged':(!key||!route||!deal||first!==undefined)?'review':ready;
    report.push({sheet:'BUS_OPERATORS',row:index+2,reference:name||'',status,
      reason:duplicate?'Corrected duplicate · Retain first record at row '+first:status==='review'?'Check operator details':'Deal recorded only'});
    if(status!==ready)continue;
    seen.set(key,index+2);
    const data={name,route,deal,payment:payment||''};
    if(apply)writes.push(client.operator.upsert({where:{outletId_key:{outletId,key}},create:{outletId,key,...data},update:data}));
  }
  if(tx)await Promise.all(writes);
  else if(writes.length)await db.$transaction(writes);
  return report;
}

// PostgreSQL owns the backlog. Redis carries only the next opaque ID so a
// newer workbook cannot overtake an older one during a Redis restart.
const queueName='tableturn-menu';
let queue:Queue|undefined;
let scheduling=false;
async function scheduleNext(){
  if(!queue||scheduling)return;
  scheduling=true;
  try{
    const row=await db.menuImport.findFirst({
      where:{state:'queued',workbook:{not:null}},
      orderBy:[{createdAt:'asc'},{id:'asc'}],select:{id:true}
    });
    if(!row)return;
    const id=row.id;
    // BullMQ coalesces duplicate submissions using this stable job ID.
    if(!await queue.getJob(id)){
      await queue.add('menu',{id},{jobId:id,removeOnComplete:true,removeOnFail:true});
    }
  }catch{
    console.error('Menu scheduling delayed. Will retry from PostgreSQL.');
  }finally{
    scheduling=false;
  }
}
export function startImports(url:string){
  if(queue)return queue;
  const connection={url,enableOfflineQueue:false,maxRetriesPerRequest:1};
  queue=new Queue(queueName,{connection});
  queue.on('error',()=>console.error('Menu queue unavailable'));
  const worker=new Worker(queueName,async job=>{
    const id:string=job.data.id;
    try{
      await db.$transaction(async tx=>{
        // A Redis reset may cause a second worker to receive the same job.
        await tx.$queryRaw`SELECT id FROM "MenuImport" WHERE id=${id} FOR UPDATE`;
        const row=await tx.menuImport.findUnique({where:{id}});
        if(!row?.workbook||row.state!=='queued')return;
        const admin=await tx.staff.findFirst({where:{id:row.staffId,outletId:row.outletId,active:true,role:'ADMIN'}});
        if(!admin)throw Error('Staff access changed');
        const report=await analyse(Buffer.from(row.workbook),row.outletId,row.apply,tx);
        await tx.menuImport.update({where:{id},data:{report,state:'completed',workbook:null}});
      },{timeout:30000});
    }catch{
      await db.menuImport.updateMany({where:{id,state:'queued'},data:{state:'failed',workbook:null}});
      throw Error('Workbook could not be processed');
    }
  },{connection:{url,maxRetriesPerRequest:null},concurrency:1});
  worker.on('error',()=>console.error('Menu worker unavailable'));
  worker.on('completed',scheduleNext);
  worker.on('failed',scheduleNext);
  void scheduleNext();
  setInterval(scheduleNext,10000).unref();
  return queue;
}

// Resume outstanding jobs on server restart, even before a new upload.
if(process.env.REDIS_URL && !process.env.NODE_TEST_CONTEXT)startImports(process.env.REDIS_URL);

api.use('/imports',async(req,res,next)=>{
  const current=await session(req.get('authorization')?.match(/^Bearer (.+)$/)?.[1]||'');
  if(!current)return res.sendStatus(401);
  if(current.staff.role!=='ADMIN')return res.sendStatus(403);
  res.locals.user=current.staff;
  next();
});
api.post('/imports/menu',express.raw({type:['application/octet-stream','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],limit:'1mb'}),async(req,res)=>{
  const {outletId,id:staffId}=res.locals.user;
  if(!Buffer.isBuffer(req.body)||req.body.length<22||req.body.readUInt32LE(0)!==0x04034b50)return res.sendStatus(400);
  if(!process.env.REDIS_URL)return res.status(503).json({error:'Menu imports require Redis'});
  const q=startImports(process.env.REDIS_URL);
  const ready=await Promise.race([
    q.waitUntilReady().then(()=>true,()=>false),
    new Promise<boolean>(resolve=>setTimeout(()=>resolve(false),4000))
  ]);
  if(!ready)return res.sendStatus(503);
  const {id}=await db.menuImport.create({data:{outletId,staffId,apply:req.query.apply==='true',workbook:new Uint8Array(req.body)}});
  void scheduleNext();
  res.status(202).json({id});
});
api.get('/imports/menu/:id',async(req,res)=>{
  const job=await db.menuImport.findFirst({where:{id:req.params.id,outletId:res.locals.user.outletId},
    select:{id:true,state:true,apply:true,report:true}});
  if(!job)return res.sendStatus(404);
  res.json(job);
});
