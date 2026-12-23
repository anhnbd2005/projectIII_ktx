import test from 'node:test';
import assert from 'node:assert/strict';
import { moveIn, setup } from './helpers.mjs';

const MANAGER = ['canbo@ktx.local','Canbo@123456'];
const OPERATIONS = ['vanhanh@ktx.local','Vanhanh@123456'];
const STUDENT1 = ['sv01@ktx.local','Sinhvien@123456'];
const STUDENT2 = ['sv02@ktx.local','Sinhvien@123456'];

/** Hợp đồng Chờ nhận phòng như sau bước xác nhận phân phòng. */
function reserve(x,{application='HS-DEMO-01',student='SV001',bed='B10-101-1',contract='HD-TEST'}={}) {
  const managerId=x.db.prepare("SELECT id FROM accounts WHERE role='MANAGER'").get().id;
  x.db.prepare("UPDATE applications SET status='DAT' WHERE code=?").run(application);
  x.db.prepare("UPDATE beds SET status='GIU_CHO' WHERE code=?").run(bed);
  x.db.prepare(`INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
    VALUES(?,?,?,?,'CHO_NHAN_PHONG',?,?)`).run(contract,application,student,bed,managerId,new Date().toISOString());
}
const bedStatus=(x,bed='B10-101-1')=>x.db.prepare('SELECT status FROM beds WHERE code=?').get(bed).status;
const contractRow=(x,code='HD-TEST')=>x.db.prepare('SELECT * FROM dorm_contracts WHERE code=?').get(code);
const reading=(room,period,e=[100,130],w=[20,26])=>({room_code:room,period,electricity_start:e[0],electricity_end:e[1],
  water_start:w[0],water_end:w[1],electricity_rate:3000,water_rate:10000});

test('check-in turns a reserved bed into an occupied one; only managers can do it, only once',async t=>{
  const x=await setup();t.after(x.cleanup);
  reserve(x);
  const manager=await x.login(...MANAGER),student=await x.login(...STUDENT1),operations=await x.login(...OPERATIONS);
  assert.equal((await x.request('POST','/api/contracts/HD-TEST/check-in',{},student)).status,403);
  assert.equal((await x.request('POST','/api/contracts/HD-TEST/check-in',{},operations)).status,403);
  const r=await x.request('POST','/api/contracts/HD-TEST/check-in',{},manager);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(contractRow(x).status,'CON_HIEU_LUC');
  assert.ok(contractRow(x).checked_in_at);
  assert.equal(bedStatus(x),'DANG_O');
  assert.equal((await x.request('POST','/api/contracts/HD-TEST/check-in',{},manager)).status,409,'không nhận phòng hai lần');
  assert.equal((await x.request('POST','/api/contracts/HD-TEST/cancel',{reason:'x'},manager)).status,409,'đã nhận phòng thì không hủy, chỉ thanh lý');
  assert.equal((await x.request('POST','/api/contracts/KHONG-CO/check-in',{},manager)).status,404);
});

test('students see only their own contract with room and bed; managers can filter',async t=>{
  const x=await setup();t.after(x.cleanup);
  reserve(x);
  const student1=await x.login(...STUDENT1),student2=await x.login(...STUDENT2),manager=await x.login(...MANAGER);
  let r=await x.request('GET','/api/contracts',undefined,student1);
  assert.equal(r.status,200);
  assert.deepEqual(r.data.items.map(c=>[c.code,c.room_code,c.bed_number,c.status]),[['HD-TEST','B10-101',1,'CHO_NHAN_PHONG']]);
  r=await x.request('GET','/api/contracts',undefined,student2);
  assert.deepEqual(r.data.items,[]);
  r=await x.request('GET','/api/contracts?status=CON_HIEU_LUC',undefined,manager);
  assert.deepEqual(r.data.items,[]);
  assert.equal(r.data.counts.CHO_NHAN_PHONG,1);
  r=await x.request('GET','/api/contracts?status=CHO_NHAN_PHONG',undefined,manager);
  assert.equal(r.data.items.length,1);
  assert.equal((await x.request('GET','/api/contracts?status=SAI',undefined,manager)).status,400);
  assert.equal((await x.request('GET','/api/contracts',undefined,await x.login(...OPERATIONS))).status,403);
});

test('terminating a contract requires a reason and all invoices paid, then frees the bed',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager);
  let r=await x.request('POST','/api/meter-readings',reading('B10-101','2026-11'),operations);
  assert.equal(r.status,201,JSON.stringify(r.data));
  const invoice=x.db.prepare("SELECT code FROM invoices WHERE student_code='SV001'").get().code;
  assert.match(invoice,/^HOADON-202611-SV001$/,'mã hóa đơn không trùng tiền tố mã hợp đồng');
  assert.equal((await x.request('POST','/api/contracts/HD-TEST/terminate',{},manager)).status,400,'phải có lý do');
  r=await x.request('POST','/api/contracts/HD-TEST/terminate',{reason:'Trả phòng cuối kỳ'},manager);
  assert.equal(r.status,409);
  assert.match(r.data.error,/hóa đơn chưa thanh toán/);
  assert.equal(bedStatus(x),'DANG_O');
  assert.equal((await x.request('PATCH',`/api/invoices/${invoice}/payment`,{status:'DA_THANH_TOAN'},operations)).status,200);
  r=await x.request('POST','/api/contracts/HD-TEST/terminate',{reason:'Trả phòng cuối kỳ'},manager);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(contractRow(x).status,'DA_THANH_LY');
  assert.equal(contractRow(x).end_reason,'Trả phòng cuối kỳ');
  assert.equal(bedStatus(x),'TRONG');
  // Phòng không còn ai ở: ghi chỉ số kỳ sau không lập hóa đơn.
  r=await x.request('POST','/api/meter-readings',reading('B10-101','2026-12',[130,140],[26,27]),operations);
  assert.equal(r.status,201);
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM invoices WHERE period='2026-12'").get().n,0);
});

test('cancelling a reserved contract stores the reason and who ended it',async t=>{
  const x=await setup();t.after(x.cleanup);
  reserve(x);
  const manager=await x.login(...MANAGER);
  const r=await x.request('POST','/api/contracts/HD-TEST/cancel',{reason:'Không đến nhận phòng'},manager);
  assert.equal(r.status,200);
  const row=contractRow(x);
  assert.equal(row.status,'DA_HUY');
  assert.equal(row.end_reason,'Không đến nhận phòng');
  assert.ok(row.ended_at && row.ended_by);
  assert.equal(bedStatus(x),'TRONG');
});

test('maintenance requests need an active stay and always use the room of that stay',async t=>{
  const x=await setup();t.after(x.cleanup);
  const student=await x.login(...STUDENT1),manager=await x.login(...MANAGER);
  let r=await x.request('POST','/api/maintenance-requests',{description:'Hỏng vòi nước'},student);
  assert.equal(r.status,409,'chưa ở KTX thì không gửi được');
  reserve(x);
  r=await x.request('POST','/api/maintenance-requests',{description:'Hỏng vòi nước'},student);
  assert.equal(r.status,409,'chờ nhận phòng cũng chưa gửi được');
  assert.equal((await x.request('POST','/api/contracts/HD-TEST/check-in',{},manager)).status,200);
  r=await x.request('POST','/api/maintenance-requests',{room_code:'B9-101',category:'NUOC',priority:'KHAN',description:'Hỏng vòi nước'},student);
  assert.equal(r.status,201,JSON.stringify(r.data));
  const row=x.db.prepare('SELECT * FROM maintenance_requests WHERE code=?').get(r.data.code);
  assert.deepEqual([row.room_code,row.category,row.priority,row.status],['B10-101','NUOC','KHAN','MOI'],'bỏ qua phòng tự nhập');
  assert.equal((await x.request('POST','/api/maintenance-requests',{category:'SAI',description:'x'},student)).status,400);
  assert.equal((await x.request('POST','/api/maintenance-requests',{priority:'SAI',description:'x'},student)).status,400);
});

test('maintenance status only moves forward and closed requests are read-only',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS),student=await x.login(...STUDENT1);
  await moveIn(x,manager);
  const code=(await x.request('POST','/api/maintenance-requests',{description:'Quạt kêu to'},student)).data.code;
  const move=(status,result)=>x.request('PATCH',`/api/maintenance-requests/${code}`,{status,...(result?{result}:{})},operations);
  assert.equal((await move('DANG_XU_LY')).status,200);
  assert.equal((await move('DA_TIEP_NHAN')).status,409,'không lùi bước');
  assert.equal((await move('DANG_XU_LY')).status,409,'không lặp lại bước hiện tại');
  assert.equal((await move('DA_HOAN_THANH')).status,400,'hoàn thành phải có kết quả');
  assert.equal((await move('DA_HOAN_THANH','Đã thay quạt')).status,200);
  assert.equal((await move('TU_CHOI','Đổi ý')).status,409,'đã kết thúc thì không sửa');
  assert.equal(x.db.prepare('SELECT status,result FROM maintenance_requests WHERE code=?').get(code).result,'Đã thay quạt');
});

test('a student can cancel only their own request, and only before it is accepted',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager);
  const student=await x.login(...STUDENT1),other=await x.login(...STUDENT2);
  const first=(await x.request('POST','/api/maintenance-requests',{description:'Bóng đèn nhấp nháy'},student)).data.code;
  const second=(await x.request('POST','/api/maintenance-requests',{description:'Cửa sổ kẹt'},student)).data.code;
  assert.equal((await x.request('POST',`/api/maintenance-requests/${first}/cancel`,{},other)).status,404,'không hủy hộ người khác');
  assert.equal((await x.request('POST',`/api/maintenance-requests/${first}/cancel`,{},operations)).status,403);
  assert.equal((await x.request('POST',`/api/maintenance-requests/${first}/cancel`,{},student)).status,200);
  assert.equal(x.db.prepare('SELECT status FROM maintenance_requests WHERE code=?').get(first).status,'DA_HUY');
  assert.equal((await x.request('PATCH',`/api/maintenance-requests/${first}`,{status:'DA_TIEP_NHAN'},operations)).status,409,'đã hủy thì không xử lý');
  assert.equal((await x.request('PATCH',`/api/maintenance-requests/${second}`,{status:'DA_TIEP_NHAN'},operations)).status,200);
  assert.equal((await x.request('POST',`/api/maintenance-requests/${second}/cancel`,{},student)).status,409,'đã tiếp nhận thì không tự hủy');
});

test('unpaid invoices past their due date become overdue; undoing a payment keeps it overdue',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager);
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101','2026-11'),operations)).status,201);
  const code=x.db.prepare('SELECT code FROM invoices').get().code;
  x.db.prepare("UPDATE invoices SET due_at='2020-01-01T00:00:00.000Z'").run();
  let r=await x.request('GET','/api/invoices',undefined,await x.login(...STUDENT1));
  assert.equal(r.data.items[0].payment_status,'QUA_HAN');
  assert.equal((await x.request('PATCH',`/api/invoices/${code}/payment`,{status:'DA_THANH_TOAN'},operations)).status,200);
  let row=x.db.prepare('SELECT * FROM invoices WHERE code=?').get(code);
  assert.equal(row.payment_status,'DA_THANH_TOAN');
  assert.ok(row.reconciled_by && row.reconciled_at);
  assert.equal((await x.request('PATCH',`/api/invoices/${code}/payment`,{status:'CHUA_THANH_TOAN'},operations)).status,200);
  row=x.db.prepare('SELECT * FROM invoices WHERE code=?').get(code);
  assert.equal(row.payment_status,'QUA_HAN');
  assert.equal(row.reconciled_by,null);
});

test('meter readings: previous end is suggested, going backwards is rejected, a wrong reading can be deleted',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager);
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101','2026-10',[100,130],[20,26]),operations)).status,201);
  let r=await x.request('GET','/api/meter-readings/previous?room=B10-101&period=2026-11',undefined,operations);
  assert.equal(r.status,200);
  assert.deepEqual([r.data.item.period,r.data.item.electricity_end,r.data.item.water_end,r.data.residents],['2026-10',130,26,1]);
  r=await x.request('GET','/api/meter-readings/previous?room=B10-101&period=2026-10',undefined,operations);
  assert.equal(r.data.item,null,'không có kỳ nào trước 2026-10');
  r=await x.request('POST','/api/meter-readings',reading('B10-101','2026-11',[120,160],[26,30]),operations);
  assert.equal(r.status,400);
  assert.match(r.data.error,/điện đầu/);
  r=await x.request('POST','/api/meter-readings',reading('B10-101','2026-10',[130,150],[26,30]),operations);
  assert.equal(r.status,409,'mỗi phòng mỗi kỳ ghi một lần');

  // Ghi sai kỳ 2026-11 → xóa rồi ghi lại.
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101','2026-11',[130,999],[26,99]),operations)).status,201);
  const wrong=x.db.prepare("SELECT id FROM meter_readings WHERE period='2026-11'").get().id;
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM invoices WHERE period='2026-11'").get().n,1);
  assert.equal((await x.request('DELETE',`/api/meter-readings/${wrong}`,undefined,await x.login(...STUDENT1))).status,403);
  r=await x.request('DELETE',`/api/meter-readings/${wrong}`,undefined,operations);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM invoices WHERE period='2026-11'").get().n,0,'hóa đơn chưa thu bị xóa theo');
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101','2026-11',[130,160],[26,30]),operations)).status,201);

  // Đã thu tiền thì không xóa chỉ số được nữa.
  const paid=x.db.prepare("SELECT code FROM invoices WHERE period='2026-10'").get().code;
  assert.equal((await x.request('PATCH',`/api/invoices/${paid}/payment`,{status:'DA_THANH_TOAN'},operations)).status,200);
  const october=x.db.prepare("SELECT id FROM meter_readings WHERE period='2026-10'").get().id;
  assert.equal((await x.request('DELETE',`/api/meter-readings/${october}`,undefined,operations)).status,409);
  assert.equal((await x.request('DELETE','/api/meter-readings/999999',undefined,operations)).status,404);
});

test('migration 009 keeps old maintenance requests with default category and priority',async t=>{
  const x=await setup();t.after(x.cleanup);
  const columns=x.db.prepare('PRAGMA table_info(maintenance_requests)').all().map(c=>c.name);
  assert.ok(columns.includes('category') && columns.includes('priority'));
  const contractColumns=x.db.prepare('PRAGMA table_info(dorm_contracts)').all().map(c=>c.name);
  for (const name of ['checked_in_at','checked_in_by','ended_at','ended_by','end_reason']) assert.ok(contractColumns.includes(name),name);
  x.db.prepare("INSERT INTO maintenance_requests(code,student_code,description,created_at) VALUES('YC-OLD','SV001','cũ',?)").run(new Date().toISOString());
  assert.deepEqual({...x.db.prepare("SELECT category,priority,status FROM maintenance_requests WHERE code='YC-OLD'").get()},{category:'KHAC',priority:'THUONG',status:'MOI'});
});
