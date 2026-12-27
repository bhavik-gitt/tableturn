const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
if (Number(process.versions.node.split('.')[0])!==22) throw Error('Use Node 22');
require('./init.cjs');
if (!fs.readFileSync('api/.env','utf8').includes('@127.0.0.1:55433/tableturn')) throw Error('Use a fresh demo directory.');
if (process.env.DATABASE_URL) throw Error('Unset external DATABASE_URL for the local demo.');
for (const args of ['ci','run generate','run services','run check:services','run migrate','test','run integration','run build','run seed']) {
 const run=spawnSync(process.execPath,[process.env.npm_execpath,...args.split(' ')],{stdio:'inherit'});
 if(run.status!==0)process.exit(1);
}
console.log('Open http://127.0.0.1:4100 in two tabs. Sign in once per role.');
const result=spawnSync(process.execPath,['--env-file=api/.env','api/dist/index.js'],{stdio:'inherit'});
process.exitCode=result.status??1;
