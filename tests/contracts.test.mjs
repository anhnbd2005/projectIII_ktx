import test from 'node:test';
import assert from 'node:assert/strict';
import { monthsAgo, moveIn, setup } from './helpers.mjs';

const MANAGER = ['canbo@ktx.local','Canbo@123456'];
const OPERATIONS = ['vanhanh@ktx.local','Vanhanh@123456'];
const STUDENT1 = ['sv01@ktx.local','Sinhvien@123456'];
const STUDENT2 = ['sv02@ktx.local','Sinhvien@123456'];
const STUDENT3 = ['sv03@ktx.local','Sinhvien@123456'];
const [M3,M2,M1,M0,NEXT] = [monthsAgo(3),monthsAgo(2),monthsAgo(1),monthsAgo(0),monthsAgo(-1)];

/** Hợp đồng Chờ nhận phòng như sau bước xác nhận phân phòng. */
function reserve(x,{application='HS-DEMO-01',student='SV001',bed='B10-101-1',contract='HD-TEST',term=null}={}) {
  const managerId=x.db.prepare("SELECT id FROM accounts WHERE role='MANAGER'").get().id;
  x.db.prepare("UPDATE applications SET status='DAT' WHERE code=?").run(application);
  x.db.prepare("UPDATE beds SET status='GIU_CHO' WHERE code=?").run(bed);
  x.db.prepare(`INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at,term_start,term_end)
    VALUES(?,?,?,?,'CHO_NHAN_PHONG',?,?,?,?)`).run(contract,application,student,bed,managerId,new Date().toISOString(),term?.[0]??null,term?.[1]??null);
}
const bedStatus=(x,bed='B10-101-1')=>x.db.prepare('SELECT status FROM beds WHERE code=?').get(bed).status;
const contractRow=(x,code='HD-TEST')=>x.db.prepare('SELECT * FROM dorm_contracts WHERE code=?').get(code);
const invoice=(x,period,student='SV001')=>x.db.prepare('SELECT * FROM invoices WHERE student_code=? AND period=?').get(student,period);
const reading=(room,period,e=[100,130],w=[20,26])=>({room_code:room,period,electricity_start:e[0],electricity_end:e[1],
  water_start:w[0],water_end:w[1],electricity_rate:3000,water_rate:10000});
const iso=days=>new Date(Date.now()+days*86400_000).toISOString();
const openRound=(code,extra={})=>({code,title:`Đợt ${code}`,semester:2,academic_year:'2026-2027',opens_at:iso(-1),closes_at:iso(5),
  quota:5,allowed_group:'TAT_CA',status:'DANG_MO',...extra});

// ---------------------------------------------------------------- Hợp đồng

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

test('a contract whose term has ended cannot be checked in',async t=>{
  const x=await setup();t.after(x.cleanup);
  reserve(x,{term:[M3,M1]});
  const r=await x.request('POST','/api/contracts/HD-TEST/check-in',{},await x.login(...MANAGER));
  assert.equal(r.status,409);
  assert.match(r.data.error,/hết thời hạn/);
  assert.equal(bedStatus(x),'GIU_CHO');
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

test('terminating bills every unbilled month (full months), requires all paid, then frees the bed',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager,{since:1});
  let r=await x.request('POST','/api/meter-readings',reading('B10-101',M0),operations);
  assert.equal(r.status,201,JSON.stringify(r.data));
  assert.equal(invoice(x,M0).code,`HOADON-${M0.replace('-','')}-SV001`,'mã hóa đơn không trùng tiền tố mã hợp đồng');
  assert.equal(invoice(x,M1),undefined,'tháng trước chưa lập hóa đơn');
  assert.equal((await x.request('POST','/api/contracts/HD-TEST/terminate',{},manager)).status,400,'phải có lý do');
  r=await x.request('POST','/api/contracts/HD-TEST/terminate',{reason:'Trả phòng'},manager);
  assert.equal(r.status,409);
  assert.match(r.data.error,/Đã lập 1 hóa đơn tiền phòng/);
  assert.match(r.data.error,/2 hóa đơn chưa thanh toán/);
  assert.equal(invoice(x,M1).room_fee,invoice(x,M1).total_amount,'tháng trước: chỉ tiền phòng, đủ tháng');
  assert.equal(bedStatus(x),'DANG_O');
  for (const period of [M1,M0])
    assert.equal((await x.request('PATCH',`/api/invoices/${invoice(x,period).code}/payment`,{status:'DA_THANH_TOAN'},operations)).status,200);
  r=await x.request('POST','/api/contracts/HD-TEST/terminate',{reason:'Trả phòng'},manager);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.equal(contractRow(x).status,'DA_THANH_LY');
  assert.equal(contractRow(x).end_reason,'Trả phòng');
  assert.equal(bedStatus(x),'TRONG');
});

test('cancelling a reserved contract stores the reason and who ended it',async t=>{
  const x=await setup();t.after(x.cleanup);
  reserve(x);
  const r=await x.request('POST','/api/contracts/HD-TEST/cancel',{reason:'Không đến nhận phòng'},await x.login(...MANAGER));
  assert.equal(r.status,200);
  const row=contractRow(x);
  assert.equal(row.status,'DA_HUY');
  assert.equal(row.end_reason,'Không đến nhận phòng');
  assert.ok(row.ended_at && row.ended_by);
  assert.equal(bedStatus(x),'TRONG');
});

test('expired contracts are flagged, stop being billed and can be terminated in bulk once paid',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager,{since:3,term:[M3,M1]});
  let r=await x.request('GET','/api/contracts?status=HET_HAN',undefined,manager);
  assert.deepEqual(r.data.items.map(c=>[c.code,c.expired]),[['HD-TEST',true]]);
  assert.equal(r.data.counts.HET_HAN,1);
  assert.equal((await x.request('POST','/api/invoices/generate',{period:M0},operations)).data.created,0,'hết hạn thì không tính tháng này');
  r=await x.request('POST','/api/contracts/terminate-expired',{},manager);
  assert.equal(r.status,200);
  assert.deepEqual([r.data.done.length,r.data.skipped.length],[0,1],'còn nợ thì chưa thanh lý');
  assert.deepEqual(x.db.prepare("SELECT period FROM invoices WHERE student_code='SV001' ORDER BY period").all().map(i=>i.period),[M3,M2,M1],
    'tự lập đủ hóa đơn các tháng trong thời hạn');
  x.db.prepare("UPDATE invoices SET payment_status='DA_THANH_TOAN'").run();
  r=await x.request('POST','/api/contracts/terminate-expired',{},manager);
  assert.deepEqual(r.data.done,['HD-TEST']);
  assert.equal(contractRow(x).status,'DA_THANH_LY');
  assert.equal(contractRow(x).end_reason,'Hết thời hạn hợp đồng');
});

test('confirming an allocation copies the round contract term; the term is locked afterwards',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER);
  assert.equal((await x.request('PATCH','/api/applications/HS-DEMO-01/review',{status:'DAT'},manager)).status,200);
  let r=await x.request('PUT','/api/rounds/DOT-DEMO',{status:'DA_DONG',term_start:M1,term_end:monthsAgo(-4)},manager);
  assert.equal(r.status,200,JSON.stringify(r.data));
  const plan=(await x.request('POST','/api/allocation-plans/generate',{round_code:'DOT-DEMO',seed:'T'},manager)).data.item;
  assert.equal((await x.request('POST',`/api/allocation-plans/${plan.code}/confirm`,{},manager)).status,200);
  const contract=x.db.prepare("SELECT term_start,term_end FROM dorm_contracts WHERE student_code='SV001'").get();
  assert.deepEqual([contract.term_start,contract.term_end],[M1,monthsAgo(-4)]);
  r=await x.request('PUT','/api/rounds/DOT-DEMO',{term_end:monthsAgo(-5)},manager);
  assert.equal(r.status,400);
  assert.match(r.data.error,/không đổi thời hạn/);
});

test('round contract term defaults from the semester and is validated',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER);
  assert.equal((await x.request('POST','/api/rounds',openRound('HK2'),manager)).status,201);
  const round=(await x.request('GET','/api/rounds',undefined,manager)).data.items.find(r=>r.code==='HK2');
  assert.deepEqual([round.term_start,round.term_end],['2027-02','2027-06']);
  assert.equal((await x.request('POST','/api/rounds',openRound('BAD1',{term_start:'2027-06',term_end:'2027-02'}),manager)).status,400);
  assert.equal((await x.request('POST','/api/rounds',openRound('BAD2',{academic_year:'năm nay'}),manager)).status,400,'không suy ra được thì phải nhập');
  assert.equal((await x.request('POST','/api/rounds',openRound('OK3',{academic_year:'năm nay',term_start:'2027-02',term_end:'2027-05'}),manager)).status,201);
});

// ---------------------------------------------------------------- Hóa đơn, điện nước

test('monthly rent invoices are created for every billable month even without a meter reading',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager,{since:1});
  assert.equal((await x.request('POST','/api/invoices/generate',{period:M2},operations)).data.created,0,'chưa nhận phòng thì chưa tính');
  let r=await x.request('POST','/api/invoices/generate',{period:M1},operations);
  assert.equal(r.status,201);
  assert.equal(r.data.created,1);
  assert.equal(invoice(x,M1).total_amount,1050000,'đủ tiền phòng P6 một tháng');
  assert.equal((await x.request('POST','/api/invoices/generate',{period:M1},operations)).data.created,0,'không lập trùng');
  assert.equal((await x.request('POST','/api/invoices/generate',{period:NEXT},operations)).status,400,'không lập trước tháng sau');
  assert.equal((await x.request('POST','/api/invoices/generate',{period:M1},manager)).status,403);
  // Ghi điện nước sau: cộng vào chính hóa đơn đó.
  r=await x.request('POST','/api/meter-readings',reading('B10-101',M1,[0,180],[0,9]),operations);
  assert.equal(r.status,201,JSON.stringify(r.data));
  const bill=invoice(x,M1);
  assert.deepEqual([bill.electricity_fee,bill.water_fee,bill.total_amount],[480000,60000,1590000]);
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM invoices WHERE student_code='SV001'").get().n,1);
});

test('a reading cannot be added to an invoice that is already paid',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager);
  await x.request('POST','/api/invoices/generate',{period:M0},operations);
  await x.request('PATCH',`/api/invoices/${invoice(x,M0).code}/payment`,{status:'DA_THANH_TOAN'},operations);
  const r=await x.request('POST','/api/meter-readings',reading('B10-101',M0),operations);
  assert.equal(r.status,409);
  assert.match(r.data.error,/đã thu tiền/);
  assert.equal(x.db.prepare('SELECT COUNT(*) n FROM meter_readings').get().n,0,'không lưu dở dang');
});

test('unpaid invoices past their due date become overdue; undoing a payment keeps it overdue',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager);
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101',M0),operations)).status,201);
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

test('meter readings: previous end is suggested, no going backwards, no future month, a wrong reading can be redone',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER),operations=await x.login(...OPERATIONS);
  await moveIn(x,manager,{since:2});
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101',M2,[100,130],[20,26]),operations)).status,201);
  let r=await x.request('GET',`/api/meter-readings/previous?room=B10-101&period=${M1}`,undefined,operations);
  assert.equal(r.status,200);
  assert.deepEqual([r.data.item.period,r.data.item.electricity_end,r.data.item.water_end,r.data.residents],[M2,130,26,1]);
  r=await x.request('GET',`/api/meter-readings/previous?room=B10-101&period=${M2}`,undefined,operations);
  assert.equal(r.data.item,null);
  r=await x.request('POST','/api/meter-readings',reading('B10-101',M1,[120,160],[26,30]),operations);
  assert.equal(r.status,400);
  assert.match(r.data.error,/điện đầu/);
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101',M2,[130,150],[26,30]),operations)).status,409,'mỗi phòng mỗi tháng ghi một lần');
  r=await x.request('POST','/api/meter-readings',reading('B10-101',NEXT,[130,150],[26,30]),operations);
  assert.equal(r.status,400,'không ghi trước tháng sau');

  // Ghi sai tháng M1 → xóa (giữ tiền phòng) rồi ghi lại.
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101',M1,[130,999],[26,99]),operations)).status,201);
  assert.ok(invoice(x,M1).electricity_fee>0);
  const wrong=x.db.prepare('SELECT id FROM meter_readings WHERE period=?').get(M1).id;
  assert.equal((await x.request('DELETE',`/api/meter-readings/${wrong}`,undefined,await x.login(...STUDENT1))).status,403);
  r=await x.request('DELETE',`/api/meter-readings/${wrong}`,undefined,operations);
  assert.equal(r.status,200,JSON.stringify(r.data));
  assert.deepEqual([invoice(x,M1).electricity_fee,invoice(x,M1).water_fee,invoice(x,M1).total_amount],[0,0,1050000],'bỏ điện nước, giữ tiền phòng');
  assert.equal((await x.request('POST','/api/meter-readings',reading('B10-101',M1,[130,160],[26,30]),operations)).status,201);

  // Đã thu tiền thì không xóa chỉ số được nữa.
  await x.request('PATCH',`/api/invoices/${invoice(x,M2).code}/payment`,{status:'DA_THANH_TOAN'},operations);
  const first=x.db.prepare('SELECT id FROM meter_readings WHERE period=?').get(M2).id;
  assert.equal((await x.request('DELETE',`/api/meter-readings/${first}`,undefined,operations)).status,409);
  assert.equal((await x.request('DELETE','/api/meter-readings/999999',undefined,operations)).status,404);
});

// ---------------------------------------------------------------- Sửa chữa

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
  assert.equal(x.db.prepare('SELECT result FROM maintenance_requests WHERE code=?').get(code).result,'Đã thay quạt');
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

// ---------------------------------------------------------------- Hồ sơ, dữ liệu

test('students already housed cannot apply again or be approved again',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER);
  await x.request('POST','/api/rounds',openRound('R2'),manager);
  const sv1=await x.login(...STUDENT1);
  const early=await x.request('POST','/api/applications',{round_code:'R2',room_type_code:'P8'},sv1);
  assert.equal(early.status,201,'nộp trước khi được xếp phòng');
  await moveIn(x,manager);
  const r=await x.request('POST','/api/applications',{round_code:'DOT-DEMO',room_type_code:'P8'},sv1);
  assert.equal(r.status,409);
  const review=await x.request('PATCH',`/api/applications/${early.data.item.code}/review`,{status:'DAT'},manager);
  assert.equal(review.status,409);
  assert.match(review.data.error,/đang có hợp đồng/);
});

test('approved applications can be revoked (before a contract) to get back under quota',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER);
  await x.request('POST','/api/rounds',openRound('Q1',{quota:1}),manager);
  const a2=(await x.request('POST','/api/applications',{round_code:'Q1',room_type_code:'P6'},await x.login(...STUDENT2))).data.item.code;
  const a3=(await x.request('POST','/api/applications',{round_code:'Q1',room_type_code:'P6'},await x.login(...STUDENT3))).data.item.code;
  assert.equal((await x.request('PATCH',`/api/applications/${a2}/review`,{status:'DAT'},manager)).status,200);
  let r=await x.request('PATCH',`/api/applications/${a3}/review`,{status:'DAT'},manager);
  assert.equal(r.status,200);
  assert.match(r.data.message,/vượt chỉ tiêu 1/);
  assert.ok((await x.request('GET','/api/fifo/Q1',undefined,manager)).data.problems.length);
  assert.equal((await x.request('PATCH',`/api/applications/${a3}/review`,{status:'KHONG_DAT'},manager)).status,400,'thu hồi phải có lý do');
  r=await x.request('PATCH',`/api/applications/${a3}/review`,{status:'KHONG_DAT',reason:'Vượt chỉ tiêu'},manager);
  assert.equal(r.status,200);
  assert.deepEqual((await x.request('GET','/api/fifo/Q1',undefined,manager)).data.problems,[]);
  assert.equal(x.db.prepare("SELECT action FROM audit_events ORDER BY id DESC LIMIT 1").get().action,'REVOKE_APPLICATION');
  // Đã có hợp đồng thì không thu hồi.
  await moveIn(x,manager);
  assert.equal((await x.request('PATCH','/api/applications/HS-DEMO-01/review',{status:'KHONG_DAT',reason:'x'},manager)).status,409);
});

test('students can withdraw an application that has no result yet',async t=>{
  const x=await setup();t.after(x.cleanup);
  const sv1=await x.login(...STUDENT1),sv2=await x.login(...STUDENT2),manager=await x.login(...MANAGER);
  assert.equal((await x.request('POST','/api/applications/HS-DEMO-01/withdraw',{},sv2)).status,404,'không rút hộ người khác');
  assert.equal((await x.request('POST','/api/applications/HS-DEMO-01/withdraw',{},manager)).status,403);
  assert.equal((await x.request('POST','/api/applications/HS-DEMO-01/withdraw',{},sv1)).status,200);
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM applications WHERE code='HS-DEMO-01'").get().n,0);
  const again=await x.request('POST','/api/applications',{round_code:'DOT-DEMO',room_type_code:'P6'},sv1);
  assert.equal(again.status,201,'rút rồi nộp lại được');
  await x.request('PATCH',`/api/applications/${again.data.item.code}/review`,{status:'DAT'},manager);
  assert.equal((await x.request('POST',`/api/applications/${again.data.item.code}/withdraw`,{},sv1)).status,409,'đã có kết quả thì không tự rút');
});

test('gender of a housed student and status of occupied rooms or buildings are protected',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER);
  await moveIn(x,manager);
  const sv1=x.db.prepare("SELECT * FROM students WHERE code='SV001'").get();
  let r=await x.request('PUT','/api/students/SV001',{...sv1,gender:'NU'},manager);
  assert.equal(r.status,409);
  const sv2=x.db.prepare("SELECT * FROM students WHERE code='SV002'").get();
  assert.equal((await x.request('PUT','/api/students/SV002',{...sv2,gender:'NAM'},manager)).status,200,'chưa ở KTX thì đổi được');
  assert.equal((await x.request('PUT','/api/rooms/B10-101',{status:'BAO_TRI'},manager)).status,409);
  assert.equal((await x.request('PUT','/api/rooms/B5-102',{status:'BAO_TRI'},manager)).status,200,'phòng trống thì bảo trì được');
  assert.equal((await x.request('PUT','/api/buildings/B10',{status:'SUA_CHUA'},manager)).status,409);
  assert.equal((await x.request('PUT','/api/buildings/B13',{status:'SUA_CHUA'},manager)).status,200);
});

// ---------------------------------------------------------------- Đăng nhập, nhật ký, tổng quan

test('five wrong passwords lock that login for a while; other accounts are unaffected',async t=>{
  // Dùng sv03: khóa lưu trong bộ nhớ tiến trình, các test sau trong file vẫn cần tài khoản cán bộ.
  const x=await setup();t.after(x.cleanup);
  for (let i=1;i<=5;i++) {
    const r=await x.request('POST','/api/auth/login',{email:'sv03@ktx.local',password:`sai-${i}`});
    assert.equal(r.status,401);
    if (i===5) assert.match(r.data.error,/tạm khóa/);
  }
  const locked=await x.request('POST','/api/auth/login',{email:'sv03@ktx.local',password:'Sinhvien@123456'});
  assert.equal(locked.status,429,'đúng mật khẩu cũng phải chờ');
  assert.equal((await x.request('POST','/api/auth/login',{email:'sv02@ktx.local',password:'Sinhvien@123456'})).status,200);
});

test('audit log shows who did what, can be filtered and paged',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER);
  assert.equal((await x.request('PUT','/api/buildings/B13',{name:'Nhà B13 (mới)'},manager)).status,200);
  await moveIn(x,manager);
  let r=await x.request('GET','/api/audit?limit=1',undefined,manager);
  assert.equal(r.status,200);
  assert.equal(r.data.items[0].action,'CHECK_IN_CONTRACT');
  assert.equal(r.data.items[0].actor_email,'canbo@ktx.local');
  assert.equal(r.data.items[0].actor_name,'Cán bộ KTX');
  assert.equal(r.data.has_more,true);
  r=await x.request('GET',`/api/audit?limit=1&before=${r.data.items[0].id}`,undefined,manager);
  assert.notEqual(r.data.items[0].action,'CHECK_IN_CONTRACT');
  r=await x.request('GET','/api/audit?entity=dorm_contracts',undefined,manager);
  assert.ok(r.data.items.every(i=>i.entity_type==='dorm_contracts'));
  r=await x.request('GET','/api/audit?q=HD-TEST',undefined,manager);
  assert.equal(r.data.items.length,1);
});

test('manager dashboard counts contracts waiting, overdue invoices and open repair requests',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login(...MANAGER);
  reserve(x);
  const totals=(await x.request('GET','/api/dashboard',undefined,manager)).data.totals;
  assert.deepEqual([totals.contracts_waiting,totals.contracts_active,totals.invoices_overdue,totals.requests_open],[1,0,0,0]);
  const student=(await x.request('GET','/api/dashboard',undefined,await x.login(...STUDENT1))).data.totals;
  assert.equal(student.contracts_waiting,undefined,'sinh viên không thấy số liệu quản lý');
});

test('migration 009 keeps old maintenance requests with default category and priority',async t=>{
  const x=await setup();t.after(x.cleanup);
  const columns=x.db.prepare('PRAGMA table_info(maintenance_requests)').all().map(c=>c.name);
  assert.ok(columns.includes('category') && columns.includes('priority'));
  const contractColumns=x.db.prepare('PRAGMA table_info(dorm_contracts)').all().map(c=>c.name);
  for (const name of ['checked_in_at','checked_in_by','ended_at','ended_by','end_reason','term_start','term_end']) assert.ok(contractColumns.includes(name),name);
  x.db.prepare("INSERT INTO maintenance_requests(code,student_code,description,created_at) VALUES('YC-OLD','SV001','cũ',?)").run(new Date().toISOString());
  assert.deepEqual({...x.db.prepare("SELECT category,priority,status FROM maintenance_requests WHERE code='YC-OLD'").get()},{category:'KHAC',priority:'THUONG',status:'MOI'});
});
