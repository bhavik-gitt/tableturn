// Run from the repo root: node --import tsx --test api/test/kitchen-live.test.ts
// Real HTTP and Socket.IO, synthetic sessions and station snapshots. No external DB.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { io as client } from 'socket.io-client';
import { app } from '../src/app.js';
import { db, digest } from '../src/db.js';

test('kitchen station notifications and recovery after a transport drop', {timeout:15000}, async t=>{
  const slips = ['one'];
  Object.assign(db.session,{findFirst:async ({where}:{where:{digest:string}})=>{
    const stationId=['main','chai'].find(id=>digest(id)===where.digest);
    if(!stationId) return null;
    return {expires:new Date(Date.now()+60000),staff:{role:'KITCHEN',id:stationId,
      outletId:'demo',stationId,station:{name:stationId}}};
  }});
  Object.assign(db.stationSlip,{findMany:async ({where}:{where:unknown})=>{
    assert.deepEqual(where,{outletId:'demo',stationId:'main',ready:false});
    return slips.map(id=>({id,ticket:{tableNo:1}}));
  }});
  process.env.PORT='0';
  delete process.env.RENDER;
  await import('../src/index.js');
  const io=app.get('io');
  const server=io.httpServer;
  t.after(async()=>{await io.close()});
  if(!server.listening) await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const kitchen=client(base,{auth:{token:'main'},transports:['websocket'],
    autoConnect:false,reconnectionDelay:100,randomizationFactor:0});
  const other=client(base,{auth:{token:'chai'},autoConnect:false});
  t.after(()=>{kitchen.disconnect();other.disconnect()});
  const wait=(socket:typeof kitchen,event:string)=>once(socket,event,{signal:AbortSignal.timeout(4000)});
  const snapshot=async()=>{
    const res=await fetch(base+'/api/v1/kitchen/tickets?station=main',{headers:{authorization:'Bearer main'}});
    assert.equal(res.status,200);
    return (await res.json()).map((s:{id:string})=>s.id);
  };
  let crossStation=0;
  other.on('ticketsChanged',()=>crossStation++);
  const connected=Promise.all([wait(kitchen,'connect'),wait(other,'connect')]);
  kitchen.connect(); other.connect();
  await connected;
  assert.deepEqual(await snapshot(),['one']);
  const event=wait(kitchen,'ticketsChanged');
  const start=performance.now();
  slips.push('two');
  io.to('main').emit('ticketsChanged');
  await event;
  assert.deepEqual(await snapshot(),['one','two']);
  const elapsed=performance.now()-start;
  t.diagnostic('Local event to HTTP snapshot: '+Math.round(elapsed)+' ms');
  assert.ok(elapsed<2000);
  const dropped=wait(kitchen,'disconnect');
  const restored=wait(kitchen,'connect');
  kitchen.io.engine.close();
  await dropped;
  assert.equal(kitchen.connected,false);
  slips.shift(); // first ticket completed while screen was offline
  slips.push('three','four');
  io.to('main').emit('ticketsChanged');
  await restored;
  assert.deepEqual(await snapshot(),['two','three','four']);
  assert.equal(crossStation,0);
});
