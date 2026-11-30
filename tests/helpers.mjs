import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { connectDatabase } from '../server/src/db.js';
import { handleAPI } from '../server/src/api.js';

export const demo = {
  seedDemo:true, secureCookie:false, appOrigin:'',
  demoAdminPassword:'Admin@123456',
  demoManagerPassword:'Canbo@123456',
  demoOperationsPassword:'Vanhanh@123456',
  demoStudentPassword:'Sinhvien@123456'
};

export async function setup() {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ktx-qa-v2-'));
  const filename=path.join(directory,'test.sqlite');
  const db=connectDatabase(filename,demo);
  const server=http.createServer((req,res)=>{void handleAPI(db,demo,req,res);});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}`;
  async function request(method,route,data,session='',headers={}) {
    const response=await fetch(base+route,{
      method,
      headers:{...(data!==undefined?{'Content-Type':'application/json'}:{}),...(session?{cookie:session}:{}),...headers},
      body:data===undefined?undefined:typeof data==='string'?data:JSON.stringify(data)
    });
    const txt=await response.text();
    let json;try{json=JSON.parse(txt)}catch{json=txt}
    return {status:response.status,data:json,cookie:response.headers.get('set-cookie')?.split(';')[0]||''};
  }
  async function login(email,pass) {
    const res=await request('POST','/api/auth/login',{email,password:pass});
    if(res.status!==200)throw Error('Failed login '+email+': '+JSON.stringify(res.data));
    return res.cookie;
  }
  async function cleanup() {
    await new Promise(resolve=>server.close(resolve));
    db.close();
    fs.rmSync(directory,{recursive:true,force:true});
  }
  return {db,filename,directory,request,login,cleanup};
}
