import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {app} from './app.js';
import {session} from './db.js';
const server=createServer(app);
const io=new Server(server);
app.set('io',io);
io.use(async(socket,next)=>{
  try{
    const s=await session(String(socket.handshake.auth.token));
    if(!s?.staff.stationId||s.staff.role!=='KITCHEN')return next(Error('Unauthorized'));
    socket.data.station=s.staff.stationId;
    socket.data.staffId=s.staff.id;
    socket.data.expiry=s.expires.getTime();
    next();
  }catch{next(Error('Unavailable'))}
});
io.on('connection',socket=>{
  socket.join([socket.data.station,'staff:'+socket.data.staffId]);
  const timer=setTimeout(()=>socket.disconnect(true),socket.data.expiry-Date.now());
  socket.on('disconnect',()=>clearTimeout(timer));
});
const port=Number(process.env.PORT||4100);
server.listen(port,process.env.RENDER?'0.0.0.0':'127.0.0.1',()=>console.log('TableTurn listening on',port));
process.on('SIGTERM',()=>io.close());
