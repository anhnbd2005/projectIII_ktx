import React, { useEffect, useState } from 'react';
import { api, dateTime, label } from '../api.js';
import { Button, ErrorBanner, Field, Hint, Panel, Section, Table, Tag } from '../components/UI.jsx';
import { useResources } from '../hooks.js';
import { AllocationBoard } from './AllocationBoard.jsx';
import { AllocationWeights, describeWeights, totalWeight } from './AllocationWeights.jsx';

const score = value => Number(value || 0).toLocaleString('vi-VN', {maximumFractionDigits: 4});

const percent = value => value==null ? '—' : `${Math.round(value*100)}%`;

export function AllocationPage({notify}) {
  const {data,loading,error} = useResources(['/api/rounds']);
  const rounds = (data['/api/rounds'] || []).filter(round => round.status === 'DA_DONG');
  const [roundCode,setRoundCode] = useState('');
  const [seed,setSeed] = useState('KTX-2026');
  const [starts,setStarts] = useState(8);
  const [iterations,setIterations] = useState(2000);
  const [defaults,setDefaults] = useState(null);
  const [weights,setWeights] = useState(null);
  const [plans,setPlans] = useState([]);
  const [plan,setPlan] = useState(null);
  const [busy,setBusy] = useState(false);
  const [pageError,setPageError] = useState('');

  useEffect(()=>{
    if (!roundCode && rounds.length) {
      const demo = rounds.find(round => round.code === 'DOT-ALGO-DEMO');
      setRoundCode((demo || rounds[0]).code);
    }
  },[rounds.length,roundCode]);

  useEffect(()=>{
    api('GET','/api/allocation-weights').then(result=>{setDefaults(result.item);setWeights(result.item);}).catch(err=>setPageError(err.message));
  },[]);

  useEffect(()=>{
    if (!roundCode) return;
    api('GET',`/api/allocation-plans?round=${encodeURIComponent(roundCode)}`)
      .then(result=>{
        setPlans(result.items);
        if (result.items.length) return api('GET',`/api/allocation-plans/${result.items[0].code}`);
        setPlan(null);
        return null;
      })
      .then(result=>{if(result)setPlan(result.item);})
      .catch(err=>setPageError(err.message));
  },[roundCode]);

  async function generate() {
    setBusy(true);setPageError('');
    try {
      const result = await api('POST','/api/allocation-plans/generate',{
        round_code:roundCode,seed,starts:Number(starts),iterations:Number(iterations),
        weights:Object.fromEntries(Object.entries(weights).map(([name,value])=>[name,Number(value)||0]))
      });
      setPlan(result.item);setPlans(current=>[result.item,...current]);notify(result.message);
    } catch (err) { setPageError(err.message);notify(err.message,'error'); }
    finally { setBusy(false); }
  }

  async function openPlan(code) {
    setBusy(true);setPageError('');
    try { const result=await api('GET',`/api/allocation-plans/${code}`);setPlan(result.item); }
    catch(err){setPageError(err.message);} finally{setBusy(false);}
  }

  async function confirm() {
    if (!plan || !window.confirm('Xác nhận sẽ giữ các giường hợp lệ và tạo hợp đồng Chờ nhận phòng. Tiếp tục?')) return;
    setBusy(true);setPageError('');
    try {
      const result=await api('POST',`/api/allocation-plans/${plan.code}/confirm`,{});
      setPlan(result.item);
      setPlans(current=>current.map(item=>item.code===plan.code?{...item,status:'DA_XAC_NHAN',confirmed_at:result.item.confirmed_at}:item));
      notify(result.message);
    } catch(err){setPageError(err.message);notify(err.message,'error');} finally{setBusy(false);}
  }

  const trace=plan?.trace;
  const borrowed=new Map((trace?.borrowed||[]).map(item=>[item.room_code,item.from]));
  return <Section title="Phân phòng" subtitle="Tạo, rà soát và xác nhận phương án bố trí phòng cho các hồ sơ đã được duyệt.">
    <Panel title="1. Tạo phương án" subtitle="Chọn đợt đăng ký đã hoàn tất để hệ thống lập phương án bố trí phù hợp.">
      <div className="form-grid">
        <Field label="Đợt đã đóng" required><select value={roundCode} onChange={e=>setRoundCode(e.target.value)} disabled={busy}><option value="">Chọn đợt</option>{rounds.map(round=><option key={round.code} value={round.code}>{round.title} · {round.code}</option>)}</select></Field>
        <Field label="Mã lần chạy" hint="Dùng để tái lập và đối chiếu kết quả."><input value={seed} onChange={e=>setSeed(e.target.value)} maxLength={80}/></Field>
        <Field label="Số lần chạy SA" hint="Giữ lần có điểm cao nhất."><input type="number" min="1" max="30" value={starts} onChange={e=>setStarts(e.target.value)}/></Field>
        <Field label="Số phép thử mỗi phòng" hint="Số lần thử hoán đổi trên mỗi phòng, trong một lần chạy."><input type="number" min="10" max="5000" value={iterations} onChange={e=>setIterations(e.target.value)}/></Field>
      </div>
      {weights&&<AllocationWeights weights={weights} defaults={defaults} planWeights={plan?.config?.weights} onChange={setWeights} disabled={busy}/>}
      <div className="form-actions"><Button onClick={generate} disabled={busy||!roundCode||!weights||totalWeight(weights)!==100}>{busy?'Đang lập phương án…':'Tạo phương án dự kiến'}</Button></div>
      <ErrorBanner message={error||pageError}/>
      {!loading&&!rounds.length&&<Hint>Chưa có đợt đã đóng. Hãy xử lý xong hồ sơ và đóng đợt trước khi chạy phân phòng.</Hint>}
    </Panel>

    {!!plans.length&&<Panel title="Các lần chạy đã lưu"><div className="plan-history">{plans.map(item=><button type="button" key={item.code} onClick={()=>openPlan(item.code)} className={plan?.code===item.code?'active':''}><strong>{item.code}</strong><span>{dateTime(item.created_at)}</span><Tag value={item.status}/></button>)}</div></Panel>}

    {plan&&<>
      <Panel title="2. Kết quả phương án" subtitle={`Mã phương án ${plan.code}`}>
        <div className="fifo-info allocation-stats">
          <div><span>Hồ sơ Đạt hợp lệ</span><strong>{plan.eligible_count}</strong></div><div><span>Được chọn để xếp</span><strong>{plan.selected_count}</strong></div><div><span>Đã xếp dự kiến</span><strong>{plan.assigned_count}</strong></div><div><span>Chưa xếp</span><strong>{plan.unassigned_count}</strong></div><div><span>Điểm tương thích</span><strong>{score(plan.compat_score)}</strong></div><div><span>Điểm cân bằng</span><strong>{score(plan.balance_score)}</strong></div><div><span>Điểm phương án</span><strong>{score(plan.plan_score)}</strong></div>
        </div>
        <div className="allocation-status-row"><Tag value={plan.status}/><span>Tạo lúc {dateTime(plan.created_at)}</span>{plan.confirmed_at&&<span>· Xác nhận lúc {dateTime(plan.confirmed_at)}</span>}</div>
        {plan.config?.weights&&<Hint>Trọng số đã dùng: {describeWeights(plan.config.weights)}</Hint>}
        {plan.status==='DU_KIEN'&&<div className="form-actions"><Button onClick={confirm} disabled={busy||!plan.assigned_count}>Xác nhận phương án</Button><Hint>Xem trước chưa thay đổi giường. Khi xác nhận, server kiểm tra lại toàn bộ ràng buộc trong một giao dịch.</Hint></div>}
      </Panel>

      <Panel title="3. Quá trình lập phương án" subtitle="Theo dõi các bước xử lý và kiểm tra của phương án đang xem.">
        <ol className="algorithm-flow">{trace?.stages?.map((stage,index)=><li key={stage}><span>{index+1}</span><div><strong>{stage}</strong></div></li>)}</ol>
        <div className="segment-grid">{trace?.segments?.map(segment=><div className="segment-card" key={segment.key}><strong>{segment.key.replace('::',' · ')}</strong><span>{segment.students} sinh viên · {segment.beds} giường</span>{segment.note?<small>Điểm: {score(segment.best_score)} · {segment.note}</small>:segment.best_score!==undefined?<small>Điểm tốt nhất: {score(segment.best_score)} · {segment.starts.length} phương án thử</small>:<small>{segment.result}</small>}{!segment.note&&!!segment.starts?.length&&<details><summary>Xem chi tiết tối ưu</summary><div className="start-list">{segment.starts.map(item=><span key={item.start}>Lần {item.start}: {item.initial_score!==undefined?<>{score(item.initial_score)} → </>:null}<b>{score(item.score)}</b>{item.attempted_moves!==undefined?` · chấp nhận ${item.accepted_moves}/${item.attempted_moves} điều chỉnh`:''}</span>)}</div></details>}</div>)}</div>
      </Panel>

      {plan.status==='DU_KIEN'&&<AllocationBoard plan={plan} onChange={setPlan} notify={notify}/>}

      {!!trace?.rooms?.length&&<Panel title="5. Sử dụng phòng và mức tương đồng" subtitle="Tính cả người đang ở sẵn trong phòng.">
        <Table headers={['Phòng','Dành cho','Số người','Lấp đầy','Tỉnh','Xã','Vùng','Trường/khoa','Ngành','Khóa','Điểm phòng']}>{trace.rooms.map(room=><tr key={room.room_code}><td><strong>{room.room_code}</strong><small className="subcell">{room.room_type_code}</small></td><td>{room.gender?label(room.gender):'—'}{borrowed.has(room.room_code)&&<small className="subcell">Phòng mượn từ tòa {label(borrowed.get(room.room_code)).toLowerCase()}</small>}</td><td>{room.occupied_before+room.assigned_students}/{room.capacity}</td>{['occupancy_rate','province_similarity','commune_similarity','region_similarity','school_similarity','program_similarity','cohort_similarity'].map(key=><td key={key}>{percent(room[key])}</td>)}<td>{room.room_similarity_score==null?'—':score(room.room_similarity_score)}</td></tr>)}</Table>
      </Panel>}

      <Panel title="6. Chi tiết bố trí" subtitle="Mọi hồ sơ Đạt của đợt.">
        <Table headers={['STT','Sinh viên','Đặc điểm tương thích','Phòng / giường','Điểm cá nhân','Kết quả']} empty={!plan.details.length}>{plan.details.map((item,index)=><tr key={item.id}><td><strong>{index+1}</strong><small className="subcell">{dateTime(item.submitted_at)}</small></td><td><strong>{item.full_name}</strong><small className="subcell">{item.student_code} · {label(item.gender)}</small></td><td>{item.faculty}<small className="subcell">{item.program?`${item.program} · `:''}{item.cohort} · {item.hometown_province}</small></td><td>{item.bed_code?<><strong>{item.room_code}</strong><small className="subcell">{item.building_name} · {item.bed_code}</small></>:<span className="muted">Chưa có chỗ</span>}</td><td>{item.compatibility_score==null?'—':score(item.compatibility_score)}</td><td><Tag value={item.status}/>{item.unassigned_reason&&<small className="subcell">{item.unassigned_reason}</small>}</td></tr>)}</Table>
      </Panel>
    </>}
  </Section>;
}
