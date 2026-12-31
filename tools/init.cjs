const fs = require('node:fs');
if (!fs.existsSync('api/.env')) {
  const secret = require('node:crypto').randomBytes(24).toString('hex');
  fs.writeFileSync('api/.env', fs.readFileSync('api/.env.example','utf8').replaceAll('REPLACE_ME',secret),{flag:'wx',mode:0o600});
}
