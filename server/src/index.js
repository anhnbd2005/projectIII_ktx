import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { connectDatabase } from './db.js';
import { handleAPI } from './api.js';

const db = connectDatabase(config.dbPath,config);
const dist = path.resolve(ROOT,'dist');
const MIME = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png',
  '.svg':'image/svg+xml', '.ico':'image/x-icon', '.woff2':'font/woff2', '.json':'application/json' };

function serveFrontend(req,res) {
  if (!fs.existsSync(path.join(dist,'index.html'))) {
    res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});
    res.end('Chưa build frontend. Chạy npm install rồi npm run dev (hoặc npm run build).');
    return;
  }
  if (req.method!=='GET' && req.method!=='HEAD') {
    res.writeHead(405);res.end();return;
  }
  let requestPath;
  try { requestPath = decodeURIComponent(new URL(req.url,'http://localhost').pathname); }
  catch { res.writeHead(400);res.end();return; }
  const resolved = path.resolve(dist,'.'+requestPath);
  if (resolved!==dist && !resolved.startsWith(dist+path.sep)) {res.writeHead(403);res.end();return;}
  const file = fs.existsSync(resolved) && fs.statSync(resolved).isFile() ? resolved : path.join(dist,'index.html');
  res.writeHead(200,{
    'Content-Type':(MIME[path.extname(file).toLowerCase()]||'application/octet-stream')+'; charset=utf-8',
    'X-Content-Type-Options':'nosniff'
  });
  if(req.method==='HEAD')return res.end();
  fs.createReadStream(file).pipe(res);
}
const server = http.createServer((req,res)=>{
  if (new URL(req.url,'http://localhost').pathname.startsWith('/api/'))
    void handleAPI(db,config,req,res);
  else serveFrontend(req,res);
});
server.listen(config.port,()=>{
  console.log(`\nKTX API: http://localhost:${config.port}/api/health`);
  console.log(`CSDL: ${config.dbPath}`);
  if (config.seedDemo) console.log('DEMO enabled - KHONG su dung mat khau demo khi deploy!');
});
function stop(){server.close(()=>{db.close();process.exit(0);});}
process.on('SIGINT',stop);
process.on('SIGTERM',stop);
