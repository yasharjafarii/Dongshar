import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {mkdirSync} from 'node:fs';
import {dirname,resolve,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import worker,{scheduled} from '../src/worker.js';
import {openDatabase} from './database.mjs';
import {maxBackupBytes} from '../public/backup-format.js';

const origin=new URL(process.env.APP_URL || 'http://localhost:3000').origin;
const dbPath=resolve(process.env.DB_PATH || 'data/dongshar.sqlite');
mkdirSync(dirname(dbPath),{recursive:true,mode:0o700});
const database=openDatabase(dbPath);
const root=fileURLToPath(new URL('../public/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const env={...process.env,APP_URL:origin,DB:database.DB,ASSETS:{async fetch(request){
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405});
  let path;
  try {path=decodeURIComponent(new URL(request.url).pathname);} catch {return new Response(null,{status:400});}
  if(path.split('/').some(p=>p.startsWith('.') || p.startsWith('_')) || path.includes('\\')) return new Response(null,{status:404});
  let file=resolve(root,'.'+path);
  if(file!==resolve(root) && !file.startsWith(resolve(root)+sep)) return new Response(null,{status:404});
  try {if(!(await stat(file)).isFile()) throw Error();} catch {
    if(extname(path)) return new Response(null,{status:404});
    file=resolve(root,'index.html');
  }
  return new Response(request.method==='HEAD'?null:await readFile(file),{headers:{'Content-Type':types[extname(file)] || 'application/octet-stream','Cache-Control':'no-cache'}});
}}};
const server=http.createServer(async(req,res)=>{
  try {
    const headers=new Headers();
    for(const [key,value] of Object.entries(req.headers)) if(value!==undefined) headers.set(key,Array.isArray(value)?value.join(', '):value);
    // Only a loopback reverse proxy may supply the real client address.
    const trusted=process.env.TRUST_PROXY==='1' && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    headers.set('CF-Connecting-IP',trusted ? (req.headers['x-real-ip'] || req.socket.remoteAddress) : req.socket.remoteAddress);
    const chunks=[]; let size=0;
    const maxSize = req.method === 'POST' && req.url.split('?')[0] === '/api/backup/restore' ? maxBackupBytes : 2*1024*1024;
    for await (const chunk of req) {
      size+=chunk.length;
      if(size>maxSize){res.writeHead(413,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:'حجم درخواست بیش از حد مجاز است'}));return;}
      chunks.push(chunk);
    }
    const url=new URL(req.url,origin);
    if(url.origin!==origin){res.writeHead(400);res.end();return;}
    const response=await worker.fetch(new Request(url,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)}),env);
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if(response.body) await pipeline(Readable.fromWeb(response.body),res); else res.end();
  } catch(error) {console.error('Request failed:',error.message);if(!res.headersSent)res.writeHead(500);res.end();}
});
let running=false;
async function tick(){if(running)return;running=true;try{await scheduled(env);}catch(error){console.error('Scheduled task failed:',error.message);}finally{running=false;}}
const timer=setInterval(tick,60*60*1000); timer.unref();
server.listen(Number(process.env.PORT || 3000),process.env.HOST || '127.0.0.1',()=>{console.log('Dongshar server ready');void tick();});
for(const signal of ['SIGTERM','SIGINT']) process.on(signal,()=>{clearInterval(timer);server.close(()=>{database.close();process.exit(0);});});
