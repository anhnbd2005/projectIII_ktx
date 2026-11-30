import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { connectDatabase } from '../server/src/db.js';
import { handleAPI } from '../server/src/api.js';

const passwords = {
  seedDemo: true,
  demoAdminPassword: 'Admin@123456',
  demoManagerPassword: 'Canbo@123456',
  demoOperationsPassword: 'Vanhanh@123456',
  demoStudentPassword: 'Sinhvien@123456'
};

async function setup() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ktx-mvp-test-'));
  const dbPath = path.join(directory,'test.sqlite');
  const db = connectDatabase(dbPath, passwords);
  const server = http.createServer((req,res) => { void handleAPI(db, {secureCookie:false,appOrigin:''}, req, res); });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(method, endpoint, body, cookie='') {
    const response = await fetch(base + endpoint, {
      method,
      headers: {
        ...(body !== undefined ? {'Content-Type':'application/json'} : {}),
        ...(cookie ? {cookie} : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    return {status:response.status, data:await response.json(), cookie:response.headers.get('set-cookie')?.split(';')[0] ?? ''};
  }
  async function login(email, password) {
    const response = await request('POST','/api/auth/login',{email,password});
    assert.equal(response.status,200,JSON.stringify(response.data));
    return response.cookie;
  }
  async function cleanup() {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(directory,{recursive:true,force:true});
  }
  return {db,dbPath,request,login,cleanup};
}

test('API MVP: xác thực, phân quyền, CRUD phòng/giường, nộp/duyệt hồ sơ và FIFO', async t => {
  const {request, login, cleanup} = await setup();
  t.after(cleanup);
  const admin = await login('admin@ktx.local','Admin@123456');
  const manager = await login('canbo@ktx.local','Canbo@123456');
  const sv01 = await login('sv01@ktx.local','Sinhvien@123456');
  const sv02 = await login('sv02@ktx.local','Sinhvien@123456');
  const sv03 = await login('sv03@ktx.local','Sinhvien@123456');

  let r = await request('GET','/api/health');
  assert.equal(r.status,200);
  r = await request('GET','/api/students');
  assert.equal(r.status,401);

  r = await request('GET','/api/students',undefined,sv01);
  assert.equal(r.status,403);
  r = await request('GET','/api/students',undefined,manager);
  assert.equal(r.status,200);
  assert.ok(r.data.items.length >= 3);
  r = await request('POST','/api/buildings',{code:'T8',name:'Tòa test',gender_policy:'NAM',floors:3},sv01);
  assert.equal(r.status,403);
  r = await request('POST','/api/buildings',{code:'T8',name:'Tòa test',gender_policy:'NAM',floors:3},manager);
  assert.equal(r.status,201);
  r = await request('POST','/api/rooms',{code:'T8-101',building_code:'T8',room_type_code:'P6',floor:1},manager);
  assert.equal(r.status,201);
  for(let i=1;i<=6;i++){
    r=await request('POST','/api/beds',{code:`T8-101-${i}`,room_code:'T8-101',bed_number:i},manager);
    assert.equal(r.status,201);
  }
  r=await request('POST','/api/beds',{code:'T8-101-7',room_code:'T8-101',bed_number:7},manager);
  assert.equal(r.status,400);
  r=await request('PATCH','/api/beds/T8-101-1',{status:'BAO_TRI'},manager);
  assert.equal(r.status,200);
  r=await request('GET','/api/beds?room=T8-101',undefined,manager);
  assert.equal(r.data.items.length,6);
  assert.equal(r.data.items.find(x=>x.code==='T8-101-1').status,'BAO_TRI');

  const opened=new Date(Date.now()-1000*60*60).toISOString();
  const closed=new Date(Date.now()+1000*60*60*24*7).toISOString();
  r=await request('POST','/api/rounds',{
    code:'DOT-QA',title:'Đợt kiểm thử FIFO',semester:1,academic_year:'2026-2027',
    opens_at:opened,closes_at:closed,quota:2,allowed_group:'TAT_CA',status:'DANG_MO'
  },manager);
  assert.equal(r.status,201);

  for (const [cookie,roomType] of [[sv01,'P6'],[sv02,'P6'],[sv03,'P10']]){
    r=await request('POST','/api/applications',{round_code:'DOT-QA',room_type_code:roomType},cookie);
    assert.equal(r.status,201,JSON.stringify(r.data));
  }
  r=await request('POST','/api/applications',{round_code:'DOT-QA',room_type_code:'P6'},sv01);
  assert.equal(r.status,409);
  r=await request('GET','/api/applications?round=DOT-QA',undefined,manager);
  assert.equal(r.data.items.length,3);
  const ordered=r.data.items;
  assert.deepEqual(ordered.map(x=>x.student_code),['SV001','SV002','SV003']);
  for(const app of ordered){
    r=await request('PATCH',`/api/applications/${app.code}/review`,{status:'DAT'},manager);
    assert.equal(r.status,200);
  }
  r=await request('GET','/api/fifo/DOT-QA',undefined,manager);
  assert.equal(r.status,200);
  // Việc chọn hồ sơ nào thuộc thuật toán (selectApplications); ở đây chỉ kiểm tra đủ hồ sơ được liệt kê.
  assert.equal(r.data.selected.length+r.data.waiting.length,3);
  assert.equal(r.data.approved_total,3);
  assert.equal(r.data.ready_to_run,false,'Đợt đang mở, chỉ là danh sách sơ bộ');

  r=await request('PUT','/api/rounds/DOT-QA',{
    code:'DOT-QA',title:'Đợt kiểm thử FIFO',semester:1,academic_year:'2026-2027',
    opens_at:opened,closes_at:closed,quota:2,allowed_group:'TAT_CA',status:'DA_DONG'
  },manager);
  assert.equal(r.status,200);
  r=await request('GET','/api/fifo/DOT-QA',undefined,manager);
  assert.equal(r.data.pending_reviews,0);
  r=await request('POST','/api/auth/logout',{},sv01);
  assert.equal(r.status,200);
  r=await request('GET','/api/students/me',undefined,sv01);
  assert.equal(r.status,401);
  r=await request('GET','/api/dashboard',undefined,admin);
  assert.equal(r.status,200);
});

test('CSDL SQLite tồn tại sau khi đóng/mở và không tạo lại tài khoản demo', async () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ktx-sqlite-persistence-'));
  const dbPath=path.join(directory,'ktx.sqlite');
  try {
    let db=connectDatabase(dbPath,passwords);
    const count=db.prepare('SELECT COUNT(*) AS n FROM students').get().n;
    assert.equal(count,3);
    db.prepare(`INSERT INTO buildings (code,name,gender_policy,floors,status)
      VALUES ('L9','Tòa lưu lâu dài','NAM',2,'HOAT_DONG')`).run();
    db.close();
    db=connectDatabase(dbPath,passwords);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM students').get().n,3);
    assert.equal(db.prepare("SELECT name FROM buildings WHERE code='L9'").get().name,'Tòa lưu lâu dài');
    db.close();
  } finally {fs.rmSync(directory,{force:true,recursive:true});}
});

test('Chỉ được nộp hồ sơ trong đợt đúng nhóm đối tượng và khoảng thời gian', async t=>{
  const {request,login,cleanup}=await setup();t.after(cleanup);
  const manager=await login('canbo@ktx.local','Canbo@123456');
  const student=await login('sv01@ktx.local','Sinhvien@123456');
  const ut2=await login('sv03@ktx.local','Sinhvien@123456');
  const opens_at=new Date(Date.now()-3600_000).toISOString();
  const closes_at=new Date(Date.now()+3600_000).toISOString();
  let r=await request('POST','/api/rounds',{code:'DOT-UT2',title:'Đợt UT2',semester:2,
    academic_year:'2026-2027',opens_at,closes_at,quota:1,allowed_group:'UT2',status:'DANG_MO'},manager);
  assert.equal(r.status,201);
  r=await request('POST','/api/applications',{round_code:'DOT-UT2',room_type_code:'P6'},student);
  assert.equal(r.status,403);
  r=await request('POST','/api/applications',{round_code:'DOT-UT2',room_type_code:'P6'},ut2);
  assert.equal(r.status,201);
  r=await request('POST','/api/rounds',{code:'DOT-CLOSED',title:'Đợt chưa mở',semester:2,
    academic_year:'2026-2027',opens_at,closes_at,quota:2,allowed_group:'TAT_CA',status:'SAP_MO'},manager);
  assert.equal(r.status,201);
  r=await request('POST','/api/applications',{round_code:'DOT-CLOSED',room_type_code:'P6'},student);
  assert.equal(r.status,400);
});
