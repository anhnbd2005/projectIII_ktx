import React, { useEffect, useMemo, useState } from 'react';
import { api, dateTime, label, money } from '../api.js';
import { Button, Empty, ErrorBanner, Field, Hint, Loading, Panel, Section, Table, Tag, TimeCell } from '../components/UI.jsx';
import { useResources } from '../hooks.js';
import { MyStayPanel } from './Contracts.jsx';

export function ApplicationReviewPage({notify}) {
  const {data,loading,error,reload}=useResources(['/api/rounds','/api/applications']);
  const rounds=data['/api/rounds']||[], applications=data['/api/applications']||[];
  const [round,setRound]=useState(''),[status,setStatus]=useState('TAT_CA');
  const [review,setReview]=useState(null),[reason,setReason]=useState('');
  const [busy,setBusy]=useState(false);
  const [fifo,setFifo]=useState(null),[fifoError,setFifoError]=useState('');
  const filtered=applications.filter(x=>(!round||x.round_code===round) && (status==='TAT_CA'||x.status===status));
  const targetRound=round || rounds[0]?.code || '';
  useEffect(()=>{if(!targetRound){setFifo(null);return;}
    api('GET',`/api/fifo/${encodeURIComponent(targetRound)}`).then(setFifo).then(()=>setFifoError('')).catch(e=>{setFifo(null);setFifoError(e.message);});
  },[targetRound,applications.length]);
  async function submitReview(e){
    e.preventDefault(); if(!review)return;
    setBusy(true);
    try{
      const x=await api('PATCH',`/api/applications/${review.code}/review`,{status:review.status,reason});
      notify(x.message);setReview(null);setReason('');await reload();
      if(targetRound){const next=await api('GET',`/api/fifo/${targetRound}`);setFifo(next);}
    }catch(e){notify(e.message,'error');}finally{setBusy(false);}
  }
  function reviewForm(a,s,revoke=false){setReview({code:a.code,status:s,name:a.student_name,revoke});setReason(revoke?'Thu hồi do vượt chỉ tiêu':'');}
  return <Section title="Xét duyệt hồ sơ nội trú" subtitle="Kiểm tra điều kiện đăng ký, phê duyệt Đạt/Không đạt hoặc yêu cầu bổ sung. Hồ sơ Đạt chưa có hợp đồng có thể thu hồi nếu vượt chỉ tiêu.">
    <Panel title="Bộ lọc hồ sơ">
      <div className="filter-row">
        <Field label="Đợt đăng ký"><select value={round} onChange={e=>{setRound(e.target.value);setReview(null);}}><option value="">Tất cả các đợt</option>{rounds.map(x=><option value={x.code} key={x.code}>{x.title} ({x.code})</option>)}</select></Field>
        <Field label="Trạng thái hồ sơ"><select value={status} onChange={e=>setStatus(e.target.value)}><option value="TAT_CA">Tất cả</option>{['CHO_DUYET','CHO_BO_SUNG','DAT','KHONG_DAT'].map(x=><option value={x} key={x}>{label(x)}</option>)}</select></Field>
      </div>
    </Panel>
    {review && <Panel title={`Xác nhận kết quả: ${review.name}`} className="accent-panel">
      <form onSubmit={submitReview}>
        <p className="review-preview">{review.revoke?<>Bạn sắp <strong>thu hồi kết quả Đạt</strong> của hồ sơ <strong>{review.code}</strong> (chuyển sang <Tag value="KHONG_DAT"/>). Các phương án phân phòng dự kiến của đợt sẽ bị hủy để lập lại.</>:<>Bạn sắp chuyển hồ sơ <strong>{review.code}</strong> sang <Tag value={review.status}/>.</>}</p>
        <Field label={review.status==='DAT'?'Ghi chú (không bắt buộc)':review.revoke?'Lý do thu hồi':'Lý do / yêu cầu bổ sung'} required={review.status!=='DAT'}>
          <textarea rows={3} maxLength={255} required={review.status!=='DAT'} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Ghi rõ lý do để sinh viên theo dõi"/>
        </Field>
        <div className="form-actions"><Button type="submit" disabled={busy}>{busy?'Đang xử lý…':'Xác nhận kết quả'}</Button><Button variant="quiet" onClick={()=>setReview(null)}>Hủy</Button></div>
      </form>
    </Panel>}
    <Panel title={`Danh sách hồ sơ (${filtered.length})`} subtitle="Hồ sơ hiển thị theo thời điểm nộp.">
      <ErrorBanner message={error}/>{loading?<Loading/>:<Table headers={['Mã hồ sơ','Sinh viên','Đợt / Loại phòng','Nộp lúc','Trạng thái','Xử lý']} empty={!filtered.length}>
        {filtered.map(a=><tr key={a.code}><td><strong>{a.code}</strong><small className="subcell">{a.evidence ? 'Có minh chứng' : 'Chưa có minh chứng'}</small></td><td>{a.student_name}<small className="subcell">{a.student_code} · {label(a.priority_group)}</small></td><td>{a.round_title}<small className="subcell">{a.room_type_name}</small></td><td><TimeCell value={a.submitted_at}/></td><td><Tag value={a.status}/>{a.review_reason&&<small className="subcell">{a.review_reason}</small>}{a.contract_status&&<small className="subcell">Hợp đồng: {label(a.contract_status)}</small>}{a.housed_elsewhere&&!a.contract_status&&<small className="subcell">Đã có chỗ ở từ đợt khác</small>}</td><td>{a.status==='CHO_DUYET'?<div className="actions"><Button variant="soft" onClick={()=>reviewForm(a,'DAT')}>Duyệt Đạt</Button><Button variant="link" onClick={()=>reviewForm(a,'CHO_BO_SUNG')}>Bổ sung</Button><Button variant="dangerLink" onClick={()=>reviewForm(a,'KHONG_DAT')}>Từ chối</Button></div>:a.status==='DAT'&&!a.contract_status?<Button variant="dangerLink" onClick={()=>reviewForm(a,'KHONG_DAT',true)}>Thu hồi Đạt</Button>:<span className="muted">Đã xử lý</span>}</td></tr>)}
      </Table>}
    </Panel>
    <Panel title="Danh sách xét phân phòng" subtitle="Mọi hồ sơ Đạt đều được xếp phòng. Hệ thống kiểm tra trước chỉ tiêu và số giường.">
      <div className="filter-row"><Field label="Chọn đợt"><select value={targetRound} onChange={e=>setRound(e.target.value)}>{rounds.map(x=><option key={x.code} value={x.code}>{x.title}</option>)}</select></Field></div>
      <ErrorBanner message={fifoError}/>
      {fifo && <>
        <div className="fifo-info"><div><span>Hồ sơ đạt</span><strong>{fifo.approved_total}</strong></div><div><span>Chỉ tiêu</span><strong>{fifo.quota}</strong></div><div><span>Chờ xét duyệt/bổ sung</span><strong>{fifo.pending_reviews}</strong></div><div><span>Đưa vào phân phòng</span><strong>{fifo.selected.length}</strong></div></div>
        {!!fifo.problems.length&&<ErrorBanner message={`Chưa thể xếp hết. ${fifo.problems.join('. ')}.`}/>}
        <Table headers={['Mã hồ sơ','Sinh viên','Giới tính','Loại phòng']} empty={!fifo.selected.length}>
          {[...fifo.selected].sort((a,b)=>a.room_type_code.localeCompare(b.room_type_code)||a.gender.localeCompare(b.gender)||a.full_name.localeCompare(b.full_name,'vi')).map(a=><tr key={a.code}><td>{a.code}</td><td>{a.full_name}<small className="subcell">{a.student_code}</small></td><td>{label(a.gender)}</td><td>{a.room_type_code}</td></tr>)}
        </Table>
        <Hint>{fifo.ready_to_run?'Đủ chỗ cho mọi hồ sơ, sẵn sàng để tạo phương án phân phòng.':'Chưa thể tạo phương án: cần đóng đợt, xử lý xong hồ sơ đang chờ và có đủ chỗ cho mọi hồ sơ Đạt.'}</Hint>
      </>}
    </Panel>
  </Section>;
}

export function StudentRegistrationPage({notify,user}) {
  const paths=['/api/rounds','/api/room-types','/api/applications','/api/contracts'];
  const {data,loading,error,reload}=useResources(paths);
  const contracts=data['/api/contracts']||[];
  const contractOf=new Map(contracts.map(c=>[c.application_code,c]));
  const housed=contracts.some(c=>['CHO_NHAN_PHONG','CON_HIEU_LUC'].includes(c.status));
  const rounds=data['/api/rounds']||[],types=[...(data['/api/room-types']||[])].sort((a,b)=>a.capacity-b.capacity||b.monthly_fee-a.monthly_fee),applications=data['/api/applications']||[];
  const [profile,setProfile]=useState(null);
  const [form,setForm]=useState({round_code:'',room_type_code:'',evidence:''});
  const selectedType=types.find(t=>t.code===form.room_type_code);
  const [saving,setSaving]=useState(false);
  const [supplement,setSupplement]=useState(null),[supplementText,setSupplementText]=useState('');
  useEffect(()=>{api('GET','/api/students/me').then(x=>setProfile(x.item)).catch(()=>{});},[user.student_code]);
  const now=new Date().toISOString();
  const openRounds=rounds.filter(r=>r.status==='DANG_MO'&&r.opens_at<=now&&r.closes_at>=now&&(!profile||r.allowed_group==='TAT_CA'||r.allowed_group===profile.priority_group));
  const submittedCodes=new Set(applications.map(a=>a.round_code));
  const notSubmitted=openRounds.filter(r=>!submittedCodes.has(r.code));
  async function submit(e){e.preventDefault();setSaving(true);try{
    const x=await api('POST','/api/applications',form);
    notify(x.message);setForm({round_code:'',room_type_code:'',evidence:''});await reload();
  }catch(e){notify(e.message,'error');}finally{setSaving(false);}}
  async function withdraw(a){if(!window.confirm(`Rút hồ sơ ${a.code} của đợt "${a.round_title}"? Bạn có thể nộp lại nếu đợt còn mở.`))return;setSaving(true);try{
    const x=await api('POST',`/api/applications/${a.code}/withdraw`,{});notify(x.message);await reload();
  }catch(e){notify(e.message,'error');}finally{setSaving(false);}}
  async function sendSupplement(e){e.preventDefault();if(!supplement)return;setSaving(true);try{
    const x=await api('PATCH',`/api/applications/${supplement}/supplement`,{evidence:supplementText});
    notify(x.message);setSupplement(null);setSupplementText('');await reload();
  }catch(e){notify(e.message,'error');}finally{setSaving(false);}}
  return <Section title="Đăng ký nội trú" subtitle="Chọn đợt đăng ký còn mở, nộp nguyện vọng loại phòng và theo dõi hồ sơ của bạn.">
    {profile&&<Panel className="student-info" title="Thông tin sinh viên"><div className="student-summary"><div><span>Mã sinh viên</span><strong>{profile.code}</strong></div><div><span>Họ và tên</span><strong>{profile.full_name}</strong></div><div><span>Giới tính</span><strong>{label(profile.gender)}</strong></div><div><span>Nhóm đăng ký</span><strong>{label(profile.priority_group)}</strong></div></div></Panel>}
    {!loading&&<MyStayPanel contracts={contracts}/>}
    <Panel title="Nộp hồ sơ đăng ký mới" subtitle="Mỗi sinh viên chỉ nộp một hồ sơ trong một đợt."><ErrorBanner message={error}/>{loading?<Loading/>:housed?<Empty message="Bạn đang có chỗ ở (hoặc đang được giữ giường) nên không cần đăng ký thêm. Liên hệ ban quản lý KTX nếu muốn gia hạn hoặc đổi phòng."/>:notSubmitted.length===0?<Empty message="Hiện không có đợt mở phù hợp, hoặc bạn đã nộp hồ sơ cho các đợt đó."/>:<form onSubmit={submit}>
      <div className="form-grid">
        <Field label="Đợt đăng ký" required><select required value={form.round_code} onChange={e=>setForm({...form,round_code:e.target.value})}><option value="">Chọn đợt</option>{notSubmitted.map(r=><option key={r.code} value={r.code}>{r.title} · {label(r.allowed_group)} · hạn {dateTime(r.closes_at)}</option>)}</select></Field>
        <Field label="Loại phòng mong muốn" required hint={selectedType?`${money(selectedType.monthly_fee)}/tháng · định mức ${selectedType.electricity_allowance} kWh điện, ${selectedType.water_allowance} m³ nước mỗi người`:undefined}><select required value={form.room_type_code} onChange={e=>setForm({...form,room_type_code:e.target.value})}><option value="">Chọn loại phòng</option>{types.map(t=><option key={t.code} value={t.code}>{t.name}</option>)}</select></Field>
        <Field label="Minh chứng / ghi chú (nếu có)" hint="Nhập mã hồ sơ hoặc thông tin giúp cán bộ đối chiếu minh chứng."><textarea rows={2} maxLength={255} value={form.evidence} onChange={e=>setForm({...form,evidence:e.target.value})} placeholder="Mô tả hoặc mã minh chứng"/></Field>
      </div>
      <div className="form-actions"><Button type="submit" disabled={saving}>{saving?'Đang nộp…':'Nộp hồ sơ'}</Button></div>
      <Hint>Hồ sơ đạt là hồ sơ đủ điều kiện xét phân phòng. Kết quả phòng và giường sẽ được cập nhật sau khi phương án được xác nhận.</Hint>
    </form>}</Panel>
    {supplement&&<Panel title={`Bổ sung hồ sơ ${supplement}`} className="accent-panel"><form onSubmit={sendSupplement}><Field label="Minh chứng / thông tin bổ sung" required><textarea required rows={3} value={supplementText} onChange={e=>setSupplementText(e.target.value)} maxLength={255}/></Field><div className="form-actions"><Button type="submit" disabled={saving}>Gửi lại hồ sơ</Button><Button variant="quiet" onClick={()=>setSupplement(null)}>Hủy</Button></div></form></Panel>}
    <Panel title="Hồ sơ của tôi"><Table headers={['Đợt đăng ký','Loại phòng','Nộp lúc','Kết quả xét duyệt','Phòng / giường','Thao tác']} empty={!applications.length}>
      {applications.map(a=><tr key={a.code}><td><strong>{a.round_title}</strong><small className="subcell">{a.code}</small></td><td>{a.room_type_name}</td><td>{dateTime(a.submitted_at)}</td><td><Tag value={a.status}/>{a.review_reason&&<small className="subcell">{a.review_reason}</small>}</td><td>{contractOf.has(a.code)?<><strong>{contractOf.get(a.code).room_code}</strong><small className="subcell">Giường {contractOf.get(a.code).bed_number} · {label(contractOf.get(a.code).status)}</small></>:<span className="muted">{a.status==='DAT'?(housed?'Đã có chỗ ở từ đợt khác':'Chờ phân phòng'):'—'}</span>}</td><td><div className="actions">{a.status==='CHO_BO_SUNG'&&<Button variant="soft" onClick={()=>{setSupplement(a.code);setSupplementText(a.evidence||'');}}>Bổ sung</Button>}{['CHO_DUYET','CHO_BO_SUNG'].includes(a.status)?<Button variant="dangerLink" disabled={saving} onClick={()=>withdraw(a)}>Rút hồ sơ</Button>:<span className="muted">—</span>}</div></td></tr>)}
    </Table></Panel>
  </Section>;
}
