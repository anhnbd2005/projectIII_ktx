import React, { useEffect, useState } from 'react';
import { api, dateTime, label, money } from '../api.js';
import { Button, Empty, ErrorBanner, Field, Loading, Panel, Section, Table, Tag } from '../components/UI.jsx';

const currentPeriod = () => new Date().toISOString().slice(0,7);

export function OperationsPage({notify}) {
  const [period,setPeriod]=useState(currentPeriod());
  const [rooms,setRooms]=useState([]),[overview,setOverview]=useState(null),[readings,setReadings]=useState([]);
  const [invoices,setInvoices]=useState([]),[requests,setRequests]=useState([]);
  const [form,setForm]=useState({room_code:'',electricity_start:0,electricity_end:0,water_start:0,water_end:0,electricity_rate:3000,water_rate:10000});
  const [busy,setBusy]=useState(false),[error,setError]=useState('');

  async function load(){
    setError('');
    try{
      const [roomData,summary,readingData,invoiceData,requestData]=await Promise.all([
        api('GET','/api/rooms'),api('GET',`/api/operations/overview?period=${period}`),
        api('GET',`/api/meter-readings?period=${period}`),api('GET','/api/invoices'),api('GET','/api/maintenance-requests')
      ]);
      setRooms(roomData.items);setOverview(summary);setReadings(readingData.items);setInvoices(invoiceData.items);setRequests(requestData.items);
    }catch(e){setError(e.message);}
  }
  useEffect(()=>{void load();},[period]);

  async function record(e){e.preventDefault();setBusy(true);try{
    const result=await api('POST','/api/meter-readings',{...form,period});notify(result.message);await load();
  }catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function payment(code,status){setBusy(true);try{const r=await api('PATCH',`/api/invoices/${code}/payment`,{status});notify(r.message);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function handleRequest(code,status){
    const needsResult=['DA_HOAN_THANH','TU_CHOI'].includes(status);
    const result=needsResult?window.prompt(status==='DA_HOAN_THANH'?'Nhập kết quả xử lý':'Nhập lý do từ chối'):'';
    if(needsResult&&!result)return;
    setBusy(true);try{const r=await api('PATCH',`/api/maintenance-requests/${code}`,{status,result});notify(r.message);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}
  }
  if(!overview&&!error)return <Loading/>;
  const t=overview?.totals||{};
  return <Section title="Vận hành – kế toán" subtitle="Ghi nhận điện nước, theo dõi công nợ và xử lý yêu cầu sửa chữa.">
    <ErrorBanner message={error}/>
    <div className="stats-grid"><Panel className="stat-card"><span className="stat-name">Phòng đã ghi chỉ số kỳ {period}</span><strong className="stat-number">{t.readings||0}</strong></Panel><Panel className="stat-card"><span className="stat-name">Hóa đơn chưa hoàn tất</span><strong className="stat-number">{t.unpaid_invoices||0}</strong><span className="stat-sub">{money(t.outstanding)}</span></Panel><Panel className="stat-card"><span className="stat-name">Yêu cầu đang xử lý</span><strong className="stat-number">{t.open_requests||0}</strong></Panel></div>
    <Panel title="Ghi chỉ số điện nước" subtitle="Hệ thống tính phần vượt định mức và lập hóa đơn cho sinh viên đang ở trong phòng.">
      <form onSubmit={record}><div className="form-grid">
        <Field label="Kỳ ghi nhận" required><input type="month" value={period} onChange={e=>setPeriod(e.target.value)} required/></Field>
        <Field label="Phòng" required><select required value={form.room_code} onChange={e=>setForm({...form,room_code:e.target.value})}><option value="">Chọn phòng</option>{rooms.map(r=><option key={r.code} value={r.code}>{r.code} · {r.building_name}</option>)}</select></Field>
        <Field label="Chỉ số điện đầu / cuối" required><div className="field-pair"><input type="number" min="0" value={form.electricity_start} onChange={e=>setForm({...form,electricity_start:e.target.value})}/><input type="number" min="0" value={form.electricity_end} onChange={e=>setForm({...form,electricity_end:e.target.value})}/></div></Field>
        <Field label="Chỉ số nước đầu / cuối" required><div className="field-pair"><input type="number" min="0" value={form.water_start} onChange={e=>setForm({...form,water_start:e.target.value})}/><input type="number" min="0" value={form.water_end} onChange={e=>setForm({...form,water_end:e.target.value})}/></div></Field>
        <Field label="Đơn giá điện"><input type="number" min="0" value={form.electricity_rate} onChange={e=>setForm({...form,electricity_rate:e.target.value})}/></Field>
        <Field label="Đơn giá nước"><input type="number" min="0" value={form.water_rate} onChange={e=>setForm({...form,water_rate:e.target.value})}/></Field>
      </div><div className="form-actions"><Button type="submit" disabled={busy}>Lưu chỉ số và lập hóa đơn</Button></div></form>
      <Table headers={['Kỳ','Phòng','Điện đầu → cuối','Nước đầu → cuối','Số người','Ghi nhận lúc']} empty={!readings.length}>{readings.map(x=><tr key={x.id}><td>{x.period}</td><td><strong>{x.room_code}</strong></td><td>{x.electricity_start} → {x.electricity_end}</td><td>{x.water_start} → {x.water_end}</td><td>{x.resident_count}</td><td>{dateTime(x.recorded_at)}</td></tr>)}</Table>
    </Panel>
    <Panel title="Hóa đơn và công nợ">
      <Table headers={['Mã hóa đơn','Sinh viên','Kỳ / Phòng','Tiền phòng','Điện, nước','Tổng tiền','Thanh toán','Đối soát']} empty={!invoices.length}>{invoices.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.full_name}<small className="subcell">{x.student_code}</small></td><td>{x.period}<small className="subcell">{x.room_code}</small></td><td>{money(x.room_fee)}</td><td>{money(x.electricity_fee+x.water_fee)}</td><td><strong>{money(x.total_amount)}</strong></td><td><Tag value={x.payment_status}/></td><td>{x.payment_status!=='DA_THANH_TOAN'?<Button variant="soft" disabled={busy} onClick={()=>payment(x.code,'DA_THANH_TOAN')}>Xác nhận đã thu</Button>:<span className="muted">{dateTime(x.reconciled_at)}</span>}</td></tr>)}</Table>
    </Panel>
    <Panel title="Yêu cầu sửa chữa">
      <Table headers={['Mã yêu cầu','Sinh viên','Phòng','Nội dung','Gửi lúc','Trạng thái','Xử lý']} empty={!requests.length}>{requests.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.full_name}<small className="subcell">{x.student_code}</small></td><td>{x.room_code||'—'}</td><td>{x.description}{x.result&&<small className="subcell">Kết quả: {x.result}</small>}</td><td>{dateTime(x.created_at)}</td><td><Tag value={x.status}/></td><td><select disabled={busy||['DA_HOAN_THANH','TU_CHOI'].includes(x.status)} value={x.status} onChange={e=>handleRequest(x.code,e.target.value)}><option value={x.status}>{label(x.status)}</option><option value="DA_TIEP_NHAN">Đã tiếp nhận</option><option value="DANG_XU_LY">Đang xử lý</option><option value="DA_HOAN_THANH">Đã hoàn thành</option><option value="TU_CHOI">Từ chối</option></select></td></tr>)}</Table>
    </Panel>
  </Section>;
}

export function StudentServicesPage({notify}) {
  const [invoices,setInvoices]=useState([]),[requests,setRequests]=useState([]),[error,setError]=useState('');
  const [form,setForm]=useState({room_code:'',description:''}),[busy,setBusy]=useState(false);
  async function load(){try{const [a,b]=await Promise.all([api('GET','/api/invoices'),api('GET','/api/maintenance-requests')]);setInvoices(a.items);setRequests(b.items);setError('');}catch(e){setError(e.message);}}
  useEffect(()=>{void load();},[]);
  async function submit(e){e.preventDefault();setBusy(true);try{const r=await api('POST','/api/maintenance-requests',form);notify(r.message);setForm({room_code:'',description:''});await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  return <Section title="Dịch vụ nội trú" subtitle="Tra cứu nghĩa vụ tài chính và gửi yêu cầu sửa chữa cơ sở vật chất."><ErrorBanner message={error}/>
    <Panel title="Gửi yêu cầu sửa chữa"><form onSubmit={submit}><div className="form-grid"><Field label="Mã phòng (nếu có)"><input value={form.room_code} onChange={e=>setForm({...form,room_code:e.target.value})} placeholder="Ví dụ: B5-101"/></Field><Field label="Nội dung yêu cầu" required><textarea required rows={3} maxLength={500} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></Field></div><div className="form-actions"><Button type="submit" disabled={busy}>Gửi yêu cầu</Button></div></form></Panel>
    <Panel title="Yêu cầu của tôi"><Table headers={['Mã yêu cầu','Phòng','Nội dung','Trạng thái','Kết quả']} empty={!requests.length}>{requests.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.room_code||'—'}</td><td>{x.description}</td><td><Tag value={x.status}/></td><td>{x.result||'—'}</td></tr>)}</Table></Panel>
    <Panel title="Hóa đơn của tôi"><Table headers={['Mã hóa đơn','Kỳ','Phòng','Tiền phòng','Điện, nước','Tổng tiền','Trạng thái']} empty={!invoices.length}>{invoices.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.period}</td><td>{x.room_code}</td><td>{money(x.room_fee)}</td><td>{money(x.electricity_fee+x.water_fee)}</td><td><strong>{money(x.total_amount)}</strong></td><td><Tag value={x.payment_status}/></td></tr>)}</Table></Panel>
  </Section>;
}
