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

/** Giả lập bước xác nhận phân phòng (hợp đồng Chờ nhận phòng, giường Giữ chỗ) rồi nhận phòng qua API. */
/** Tháng cách đây n tháng theo giờ máy (YYYY-MM); n âm là tháng sau. */
export function monthsAgo(n=0) {
  const d=new Date();d.setDate(1);d.setMonth(d.getMonth()-n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
}

/** since: nhận phòng từ n tháng trước (để test tính tiền nhiều tháng). term: [từ tháng, đến tháng] của hợp đồng. */
export async function moveIn(x,manager,{application='HS-DEMO-01',student='SV001',bed='B10-101-1',contract='HD-TEST',since=0,term=null}={}) {
  const managerId=x.db.prepare("SELECT id FROM accounts WHERE role='MANAGER'").get().id;
  x.db.prepare("UPDATE applications SET status='DAT' WHERE code=?").run(application);
  x.db.prepare("UPDATE beds SET status='GIU_CHO' WHERE code=?").run(bed);
  x.db.prepare(`INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
    VALUES(?,?,?,?,'CHO_NHAN_PHONG',?,?)`).run(contract,application,student,bed,managerId,new Date().toISOString());
  const r=await x.request('POST',`/api/contracts/${contract}/check-in`,{},manager);
  if(r.status!==200)throw Error(JSON.stringify(r.data));
  if(term)x.db.prepare('UPDATE dorm_contracts SET term_start=?,term_end=? WHERE code=?').run(term[0],term[1],contract);
  if(since)x.db.prepare('UPDATE dorm_contracts SET checked_in_at=? WHERE code=?').run(`${monthsAgo(since)}-01T08:00:00.000Z`,contract);
}
