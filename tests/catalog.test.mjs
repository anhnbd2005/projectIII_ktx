import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';

const student = {
  code:'SV100', full_name:'Phạm Thử Nghiệm', email:'sv100@ktx.local', gender:'NAM', cohort:'K70',
  school_code:'ORG07', program_code:'IT1', province_code:'31', initial_password:'Sinhvien@123456'
};

test('catalog is available to managers only and communes are filtered by province', async t => {
  const env = await setup();
  t.after(env.cleanup);
  const manager = await env.login('canbo@ktx.local','Canbo@123456');
  const sv = await env.login('sv01@ktx.local','Sinhvien@123456');
  assert.equal((await env.request('GET','/api/catalog/schools',undefined,sv)).status,403);
  assert.equal((await env.request('GET','/api/catalog/programs',undefined,manager)).data.items.length,68);
  assert.equal((await env.request('GET','/api/catalog/communes?province=31',undefined,manager)).data.items.length,114);
  assert.equal((await env.request('GET','/api/catalog/communes',undefined,manager)).status,400);
});

test('students are saved with catalog codes and consistent names', async t => {
  const env = await setup();
  t.after(env.cleanup);
  const manager = await env.login('canbo@ktx.local','Canbo@123456');
  const [commune] = (await env.request('GET','/api/catalog/communes?province=31',undefined,manager)).data.items;
  const post = data => env.request('POST','/api/students',{...student,...data},manager);
  const saved = () => env.db.prepare("SELECT * FROM students WHERE code='SV100'").get();

  assert.equal((await post({school_code:''})).status,400);
  assert.equal((await post({program_code:'KHONG-CO'})).status,400);
  assert.equal((await post({program_code:'ME1'})).status,400,'ngành phải thuộc trường đã chọn');
  assert.equal((await post({province_code:'01',commune_code:commune.code})).status,400,'xã phải thuộc tỉnh đã chọn');
  assert.equal(saved(),undefined);

  const created = await post({commune_code:commune.code});
  assert.equal(created.status,201,JSON.stringify(created.data));
  assert.equal(saved().faculty,'Trường Công nghệ Thông tin và Truyền thông');
  assert.equal(saved().program,'Khoa học Máy tính');
  assert.equal(saved().hometown_province,'Hải Phòng');
  assert.equal(saved().commune_code,commune.code);

  const updated = await env.request('PUT','/api/students/SV100',{school_code:'ORG06',program_code:'',province_code:'40',commune_code:''},manager);
  assert.equal(updated.status,200,JSON.stringify(updated.data));
  assert.deepEqual([saved().faculty,saved().program,saved().program_code,saved().hometown_province,saved().commune_code],
    ['Trường Cơ khí',null,null,'Nghệ An',null]);
});
