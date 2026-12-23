import React, { useEffect, useMemo, useState } from 'react';
import { api, dateTime, label, money } from '../api.js';
import { Button, ErrorBanner, Field, FilterInput, Hint, Loading, Panel, Section, Table, Tag } from '../components/UI.jsx';

const STATUSES = ['CHO_NHAN_PHONG','CON_HIEU_LUC','DA_THANH_LY','DA_HUY'];

/** Cán bộ quản lý: hợp đồng sinh ra khi xác nhận phương án phân phòng → nhận phòng / hủy / thanh lý. */
export function ContractsPage({notify}) {
  const [items,setItems]=useState(null),[counts,setCounts]=useState({}),[rounds,setRounds]=useState([]);
  const [status,setStatus]=useState(''),[round,setRound]=useState(''),[search,setSearch]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');

  async function load(){
    setError('');
    try{
      const query=new URLSearchParams();if(status)query.set('status',status);if(round)query.set('round',round);
      const [data,roundData]=await Promise.all([api('GET',`/api/contracts?${query}`),api('GET','/api/rounds')]);
      setItems(data.items);setCounts(data.counts);setRounds(roundData.items);
    }catch(e){setError(e.message);setItems([]);}
  }
  useEffect(()=>{void load();},[status,round]);

  const shown=useMemo(()=>{
    const q=search.trim().toLowerCase();
    if(!items||!q)return items||[];
    return items.filter(x=>[x.code,x.student_code,x.full_name,x.room_code,x.bed_code].some(v=>String(v||'').toLowerCase().includes(q)));
  },[items,search]);

  async function act(contract,action){
    let body={};
    if(action==='check-in'){
      if(!window.confirm(`Xác nhận ${contract.full_name} đã đến nhận phòng ${contract.room_code}, giường ${contract.bed_number}?`))return;
    }else{
      const reason=window.prompt(action==='cancel'
        ?`Lý do hủy hợp đồng của ${contract.full_name} (giường sẽ trả về Trống):`
        :`Lý do thanh lý hợp đồng của ${contract.full_name} (trả phòng):`);
      if(!reason)return;
      body={reason};
    }
    setBusy(true);
    try{const r=await api('POST',`/api/contracts/${contract.code}/${action}`,body);notify(r.message);await load();}
    catch(e){notify(e.message,'error');}
    finally{setBusy(false);}
  }

  return <Section title="Hợp đồng lưu trú" subtitle="Theo dõi hợp đồng sau khi xác nhận phân phòng: xác nhận nhận phòng, hủy khi sinh viên không đến, thanh lý khi trả phòng.">
    <ErrorBanner message={error}/>
    <div className="stats-grid stats-grid-4">{STATUSES.map(s=><Panel key={s} className="stat-card">
      <span className="stat-name">{label(s)}</span><strong className="stat-number">{counts[s]??0}</strong>
    </Panel>)}</div>
    <Panel title="Danh sách hợp đồng">
      <div className="filter-row">
        <Field label="Trạng thái"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tất cả</option>{STATUSES.map(s=><option key={s} value={s}>{label(s)}</option>)}</select></Field>
        <Field label="Đợt đăng ký"><select value={round} onChange={e=>setRound(e.target.value)}><option value="">Tất cả các đợt</option>{rounds.map(r=><option key={r.code} value={r.code}>{r.title} · {r.code}</option>)}</select></Field>
        <Field label="Tìm kiếm"><FilterInput value={search} onChange={setSearch} placeholder="Mã hợp đồng, sinh viên, phòng"/></Field>
      </div>
      {items===null?<Loading/>:<Table headers={['Hợp đồng','Sinh viên','Phòng / giường','Trạng thái','Mốc thời gian','Thao tác']} empty={!shown.length}>
        {shown.map(x=><tr key={x.code}>
          <td><strong>{x.code}</strong><small className="subcell">{x.round_title}</small></td>
          <td>{x.full_name}<small className="subcell">{x.student_code} · {label(x.gender)}</small></td>
          <td><strong>{x.room_code}</strong><small className="subcell">{x.building_name} · giường {x.bed_number} · {money(x.monthly_fee)}/tháng</small></td>
          <td><Tag value={x.status}/>{x.status==='CON_HIEU_LUC'&&x.unpaid_invoices>0&&<small className="subcell">Còn {x.unpaid_invoices} hóa đơn chưa thu</small>}</td>
          <td>
            <small className="subcell">Tạo: {dateTime(x.created_at)}</small>
            {x.checked_in_at&&<small className="subcell">Nhận phòng: {dateTime(x.checked_in_at)}</small>}
            {x.ended_at&&<small className="subcell">{x.status==='DA_HUY'?'Hủy':'Thanh lý'}: {dateTime(x.ended_at)}{x.end_reason?` · ${x.end_reason}`:''}</small>}
          </td>
          <td><div className="actions">
            {x.status==='CHO_NHAN_PHONG'&&<><Button variant="soft" disabled={busy} onClick={()=>act(x,'check-in')}>Nhận phòng</Button><Button variant="dangerLink" disabled={busy} onClick={()=>act(x,'cancel')}>Hủy</Button></>}
            {x.status==='CON_HIEU_LUC'&&<Button variant="outline" disabled={busy} onClick={()=>act(x,'terminate')}>Thanh lý</Button>}
            {['DA_THANH_LY','DA_HUY'].includes(x.status)&&<span className="muted">—</span>}
          </div></td>
        </tr>)}
      </Table>}
      <Hint>Hợp đồng được tạo khi xác nhận phương án phân phòng. Chỉ sinh viên đã nhận phòng mới được lập hóa đơn và gửi yêu cầu sửa chữa. Muốn thanh lý, sinh viên phải thanh toán hết hóa đơn.</Hint>
    </Panel>
  </Section>;
}

/** Sinh viên: hợp đồng / chỗ ở hiện tại. */
export function MyStayPanel({contracts}) {
  const current=contracts.find(c=>c.status==='CON_HIEU_LUC')||contracts.find(c=>c.status==='CHO_NHAN_PHONG');
  if(!current)return <Panel title="Chỗ ở của tôi"><p className="muted">Bạn chưa được xếp phòng. Kết quả sẽ hiện ở đây sau khi cán bộ xác nhận phương án phân phòng.</p></Panel>;
  return <Panel title="Chỗ ở của tôi" className="accent-panel">
    <div className="student-summary">
      <div><span>Phòng</span><strong>{current.room_code}</strong></div>
      <div><span>Giường</span><strong>Số {current.bed_number}</strong></div>
      <div><span>Nhà · loại phòng</span><strong>{current.building_name} · {current.room_type_name}</strong></div>
      <div><span>Trạng thái</span><strong><Tag value={current.status}/></strong></div>
    </div>
    {current.status==='CHO_NHAN_PHONG'&&<Hint>Giường đang được giữ cho bạn. Hãy đến ban quản lý KTX làm thủ tục nhận phòng; nếu không đến, hợp đồng có thể bị hủy.</Hint>}
  </Panel>;
}
