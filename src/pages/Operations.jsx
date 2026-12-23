import React, { useEffect, useState } from 'react';
import { api, dateTime, label, maintenanceCategories, money, monthLabel, shortDate, thisMonth } from '../api.js';
import { Button, Empty, ErrorBanner, Field, Hint, Loading, Panel, Section, Table, Tag } from '../components/UI.jsx';
import { MyStayPanel } from './Contracts.jsx';

const currentPeriod = thisMonth;
const OPEN_REQUEST = ['MOI','DA_TIEP_NHAN','DANG_XU_LY'];
/** Bước tiếp theo hợp lệ của một yêu cầu sửa chữa (khớp canMoveRequest ở server). */
function nextSteps(status) {
  const at = OPEN_REQUEST.indexOf(status);
  if (at < 0) return [];
  return [...OPEN_REQUEST.slice(at + 1), 'DA_HOAN_THANH', 'TU_CHOI'];
}
const emptyReading = { room_code:'', electricity_start:0, electricity_end:0, water_start:0, water_end:0, electricity_rate:3000, water_rate:10000 };

export function OperationsPage({notify}) {
  const [period,setPeriod]=useState(currentPeriod());
  const [rooms,setRooms]=useState([]),[overview,setOverview]=useState(null),[readings,setReadings]=useState([]);
  const [invoices,setInvoices]=useState([]),[requests,setRequests]=useState([]);
  const [form,setForm]=useState(emptyReading),[previous,setPrevious]=useState(null);
  const [invoiceFilter,setInvoiceFilter]=useState('CHUA_HOAN_TAT');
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

  // Chọn phòng → lấy chỉ số cuối kỳ trước làm chỉ số đầu kỳ này.
  useEffect(()=>{
    if(!form.room_code){setPrevious(null);return;}
    let alive=true;
    api('GET',`/api/meter-readings/previous?room=${encodeURIComponent(form.room_code)}&period=${period}`)
      .then(r=>{
        if(!alive)return;
        setPrevious(r);
        const e=r.item?.electricity_end??0,w=r.item?.water_end??0;
        setForm(f=>({...f,electricity_start:e,electricity_end:e,water_start:w,water_end:w,
          electricity_rate:r.item?.electricity_rate??f.electricity_rate,water_rate:r.item?.water_rate??f.water_rate}));
      })
      .catch(()=>alive&&setPrevious(null));
    return()=>{alive=false;};
  },[form.room_code,period]);

  async function record(e){e.preventDefault();setBusy(true);try{
    const result=await api('POST','/api/meter-readings',{...form,period});notify(result.message);
    setForm(emptyReading);setPrevious(null);await load();
  }catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function removeReading(x){
    if(!window.confirm(`Xóa chỉ số phòng ${x.room_code} kỳ ${x.period}? Các hóa đơn chưa thu của phòng trong kỳ này cũng bị xóa để ghi lại.`))return;
    setBusy(true);try{const r=await api('DELETE',`/api/meter-readings/${x.id}`);notify(r.message);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}
  }
  async function generateRent(){
    if(!window.confirm(`Lập hóa đơn tiền phòng tháng ${monthLabel(period)} cho mọi sinh viên đang ở chưa có hóa đơn tháng này? Ghi điện nước sau sẽ được cộng vào hóa đơn.`))return;
    setBusy(true);try{const r=await api('POST','/api/invoices/generate',{period});notify(r.message);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}
  }
  async function payment(code,status){setBusy(true);try{const r=await api('PATCH',`/api/invoices/${code}/payment`,{status});notify(r.message);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function handleRequest(code,status){
    const needsResult=['DA_HOAN_THANH','TU_CHOI'].includes(status);
    const result=needsResult?window.prompt(status==='DA_HOAN_THANH'?'Nhập kết quả xử lý':'Nhập lý do từ chối'):'';
    if(needsResult&&!result)return;
    setBusy(true);try{const r=await api('PATCH',`/api/maintenance-requests/${code}`,{status,result});notify(r.message);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}
  }
  if(!overview&&!error)return <Loading/>;
  const t=overview?.totals||{};
  const shownInvoices=invoices.filter(x=>invoiceFilter==='TAT_CA'||(invoiceFilter==='CHUA_HOAN_TAT'?x.payment_status!=='DA_THANH_TOAN':x.payment_status===invoiceFilter));
  const roomInfo=rooms.find(r=>r.code===form.room_code);
  return <Section title="Vận hành – kế toán" subtitle="Ghi nhận điện nước, theo dõi công nợ và xử lý yêu cầu sửa chữa.">
    <ErrorBanner message={error}/>
    <div className="stats-grid"><Panel className="stat-card"><span className="stat-name">Phòng đã ghi chỉ số kỳ {period}</span><strong className="stat-number">{t.readings||0}</strong></Panel><Panel className="stat-card"><span className="stat-name">Hóa đơn chưa hoàn tất</span><strong className="stat-number">{t.unpaid_invoices||0}</strong><span className="stat-sub">{money(t.outstanding)}</span></Panel><Panel className="stat-card"><span className="stat-name">Yêu cầu đang xử lý</span><strong className="stat-number">{t.open_requests||0}</strong></Panel></div>
    <Panel title="Ghi chỉ số điện nước" subtitle="Phần vượt định mức chia đều cho sinh viên phải trả tiền tháng đó và cộng vào hóa đơn tháng (tạo hóa đơn nếu chưa có).">
      <form onSubmit={record}><div className="form-grid">
        <Field label="Kỳ ghi nhận" required><input type="month" value={period} max={thisMonth()} onChange={e=>e.target.value&&setPeriod(e.target.value)} required/></Field>
        <Field label="Phòng" required><select required value={form.room_code} onChange={e=>setForm({...form,room_code:e.target.value})}><option value="">Chọn phòng</option>{rooms.map(r=><option key={r.code} value={r.code}>{r.code} · {r.building_name}</option>)}</select></Field>
        <Field label="Chỉ số điện đầu / cuối" required><div className="field-pair"><input type="number" min="0" value={form.electricity_start} onChange={e=>setForm({...form,electricity_start:e.target.value})}/><input type="number" min="0" value={form.electricity_end} onChange={e=>setForm({...form,electricity_end:e.target.value})}/></div></Field>
        <Field label="Chỉ số nước đầu / cuối" required><div className="field-pair"><input type="number" min="0" value={form.water_start} onChange={e=>setForm({...form,water_start:e.target.value})}/><input type="number" min="0" value={form.water_end} onChange={e=>setForm({...form,water_end:e.target.value})}/></div></Field>
        <Field label="Đơn giá điện"><input type="number" min="0" value={form.electricity_rate} onChange={e=>setForm({...form,electricity_rate:e.target.value})}/></Field>
        <Field label="Đơn giá nước"><input type="number" min="0" value={form.water_rate} onChange={e=>setForm({...form,water_rate:e.target.value})}/></Field>
      </div>
      {form.room_code&&previous&&<p className="reading-hint">
        {previous.item
          ?<>Kỳ trước ({previous.item.period}): điện cuối <strong>{previous.item.electricity_end}</strong>, nước cuối <strong>{previous.item.water_end}</strong> — đã điền sẵn làm chỉ số đầu kỳ.</>
          :<>Phòng chưa có chỉ số kỳ nào trước {period}; nhập chỉ số đầu theo đồng hồ.</>}
        {' '}Tháng {monthLabel(period)} có <strong>{previous.residents}</strong> sinh viên phải trả tiền{roomInfo?` / ${roomInfo.capacity} chỗ`:''}{previous.residents===0?' — sẽ chỉ lưu chỉ số, không tính tiền.':'.'}
      </p>}
      <div className="form-actions"><Button type="submit" disabled={busy}>Lưu chỉ số và tính tiền</Button></div></form>
      <Table headers={['Kỳ','Phòng','Điện đầu → cuối','Nước đầu → cuối','Số người','Ghi nhận lúc','']} empty={!readings.length}>{readings.map(x=><tr key={x.id}><td>{x.period}</td><td><strong>{x.room_code}</strong></td><td>{x.electricity_start} → {x.electricity_end}</td><td>{x.water_start} → {x.water_end}</td><td>{x.resident_count}</td><td>{dateTime(x.recorded_at)}</td><td><Button variant="dangerLink" disabled={busy} onClick={()=>removeReading(x)}>Xóa để ghi lại</Button></td></tr>)}</Table>
    </Panel>
    <Panel title="Hóa đơn và công nợ" subtitle="Tiền phòng tính đủ tháng cho mỗi tháng sinh viên ở trong thời hạn hợp đồng. Hóa đơn chưa thu quá hạn nộp tự chuyển sang Quá hạn.">
      <div className="form-actions" style={{marginTop:0,marginBottom:14}}><Button variant="soft" disabled={busy} onClick={generateRent}>Lập hóa đơn tiền phòng tháng {monthLabel(period)}</Button><small className="muted">Dùng cho phòng chưa ghi điện nước; không lập trùng.</small></div>
      <div className="filter-row"><Field label="Hiển thị"><select value={invoiceFilter} onChange={e=>setInvoiceFilter(e.target.value)}>
        <option value="CHUA_HOAN_TAT">Chưa hoàn tất (chưa thu, quá hạn)</option><option value="QUA_HAN">Quá hạn</option><option value="DA_THANH_TOAN">Đã thanh toán</option><option value="TAT_CA">Tất cả</option>
      </select></Field></div>
      <Table headers={['Mã hóa đơn','Sinh viên','Kỳ / Phòng','Tiền phòng','Điện, nước','Tổng tiền','Hạn nộp','Thanh toán','Đối soát']} empty={!shownInvoices.length}>{shownInvoices.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.full_name}<small className="subcell">{x.student_code}</small></td><td>{x.period}<small className="subcell">{x.room_code}</small></td><td>{money(x.room_fee)}</td><td>{money(x.electricity_fee+x.water_fee)}</td><td><strong>{money(x.total_amount)}</strong></td><td>{shortDate(x.due_at)}</td><td><Tag value={x.payment_status}/></td><td>{x.payment_status!=='DA_THANH_TOAN'
        ?<Button variant="soft" disabled={busy} onClick={()=>payment(x.code,'DA_THANH_TOAN')}>Xác nhận đã thu</Button>
        :<><span className="muted">{dateTime(x.reconciled_at)}</span><Button variant="dangerLink" disabled={busy} onClick={()=>window.confirm(`Hoàn tác xác nhận đã thu của hóa đơn ${x.code}?`)&&payment(x.code,'CHUA_THANH_TOAN')}>Hoàn tác</Button></>}</td></tr>)}</Table>
    </Panel>
    <Panel title="Yêu cầu sửa chữa" subtitle="Yêu cầu còn mở hiển thị trước, yêu cầu khẩn cấp lên đầu. Trạng thái chỉ đi tiếp, không quay lại bước trước.">
      <Table headers={['Mã yêu cầu','Sinh viên','Phòng','Loại / mức độ','Nội dung','Gửi lúc','Trạng thái','Xử lý']} empty={!requests.length}>{requests.map(x=>{
        const steps=nextSteps(x.status);
        return <tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.full_name}<small className="subcell">{x.student_code}</small></td><td>{x.room_code||'—'}</td><td>{label(x.category)}<small className="subcell">{x.priority==='KHAN'?<Tag value="KHAN"/>:'Thông thường'}</small></td><td>{x.description}{x.result&&<small className="subcell">Kết quả: {x.result}</small>}</td><td>{dateTime(x.created_at)}</td><td><Tag value={x.status}/></td><td>{steps.length
          ?<select style={{minWidth:150}} disabled={busy} value="" onChange={e=>e.target.value&&handleRequest(x.code,e.target.value)}><option value="">Chuyển sang…</option>{steps.map(s=><option key={s} value={s}>{label(s)}</option>)}</select>
          :<span className="muted">Đã kết thúc</span>}</td></tr>;
      })}</Table>
    </Panel>
  </Section>;
}

export function StudentServicesPage({notify}) {
  const [invoices,setInvoices]=useState([]),[requests,setRequests]=useState([]),[contracts,setContracts]=useState(null),[error,setError]=useState('');
  const [form,setForm]=useState({category:'KHAC',priority:'THUONG',description:''}),[busy,setBusy]=useState(false);
  async function load(){try{
    const [a,b,c]=await Promise.all([api('GET','/api/invoices'),api('GET','/api/maintenance-requests'),api('GET','/api/contracts')]);
    setInvoices(a.items);setRequests(b.items);setContracts(c.items);setError('');
  }catch(e){setError(e.message);setContracts([]);}}
  useEffect(()=>{void load();},[]);
  const stay=contracts?.find(c=>c.status==='CON_HIEU_LUC');
  async function submit(e){e.preventDefault();setBusy(true);try{const r=await api('POST','/api/maintenance-requests',form);notify(r.message);setForm({category:'KHAC',priority:'THUONG',description:''});await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  async function cancel(code){if(!window.confirm('Hủy yêu cầu sửa chữa này?'))return;setBusy(true);try{const r=await api('POST',`/api/maintenance-requests/${code}/cancel`,{});notify(r.message);await load();}catch(e){notify(e.message,'error');}finally{setBusy(false);}}
  if(contracts===null)return <Loading/>;
  const unpaid=invoices.filter(x=>x.payment_status!=='DA_THANH_TOAN');
  return <Section title="Dịch vụ nội trú" subtitle="Tra cứu chỗ ở, nghĩa vụ tài chính và gửi yêu cầu sửa chữa cơ sở vật chất."><ErrorBanner message={error}/>
    <MyStayPanel contracts={contracts}/>
    <Panel title="Gửi yêu cầu sửa chữa" subtitle={stay?`Yêu cầu được gửi cho phòng ${stay.room_code} (${stay.building_name}).`:undefined}>
      {stay?<form onSubmit={submit}><div className="form-grid">
        <Field label="Loại sự cố" required><select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}>{maintenanceCategories.map(c=><option key={c} value={c}>{label(c)}</option>)}</select></Field>
        <Field label="Mức độ" required hint="Khẩn cấp: mất điện, rò rỉ nước, nguy cơ mất an toàn."><select value={form.priority} onChange={e=>setForm({...form,priority:e.target.value})}><option value="THUONG">Thông thường</option><option value="KHAN">Khẩn cấp</option></select></Field>
        <Field label="Nội dung yêu cầu" required><textarea required rows={3} maxLength={500} value={form.description} onChange={e=>setForm({...form,description:e.target.value})} placeholder="Mô tả sự cố, vị trí trong phòng"/></Field>
      </div><div className="form-actions"><Button type="submit" disabled={busy}>Gửi yêu cầu</Button></div></form>
      :<Empty message="Chỉ sinh viên đã nhận phòng mới gửi được yêu cầu sửa chữa."/>}
    </Panel>
    <Panel title="Yêu cầu của tôi"><Table headers={['Mã yêu cầu','Phòng','Loại','Nội dung','Trạng thái','Kết quả','']} empty={!requests.length}>{requests.map(x=><tr key={x.code}><td><strong>{x.code}</strong><small className="subcell">{dateTime(x.created_at)}</small></td><td>{x.room_code||'—'}</td><td>{label(x.category)}{x.priority==='KHAN'&&<small className="subcell"><Tag value="KHAN"/></small>}</td><td>{x.description}</td><td><Tag value={x.status}/></td><td>{x.result||'—'}</td><td>{x.status==='MOI'?<Button variant="dangerLink" disabled={busy} onClick={()=>cancel(x.code)}>Hủy</Button>:null}</td></tr>)}</Table></Panel>
    <Panel title="Hóa đơn của tôi" subtitle={unpaid.length?`Còn ${unpaid.length} hóa đơn chưa thanh toán, tổng ${money(unpaid.reduce((s,x)=>s+x.total_amount,0))}.`:undefined}><Table headers={['Mã hóa đơn','Kỳ','Phòng','Tiền phòng','Điện, nước','Tổng tiền','Hạn nộp','Trạng thái']} empty={!invoices.length}>{invoices.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.period}</td><td>{x.room_code}</td><td>{money(x.room_fee)}</td><td>{money(x.electricity_fee+x.water_fee)}</td><td><strong>{money(x.total_amount)}</strong></td><td>{shortDate(x.due_at)}</td><td><Tag value={x.payment_status}/></td></tr>)}</Table><Hint>Thanh toán tại phòng kế toán KTX. Trạng thái được cập nhật sau khi kế toán đối soát.</Hint></Panel>
  </Section>;
}
