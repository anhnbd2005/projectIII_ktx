import React, { useEffect, useMemo, useState } from 'react';
import { api, label } from '../api.js';
import { ErrorBanner, Field, FilterInput, Hint, Loading, Panel } from '../components/UI.jsx';

const score = value => Number(value || 0).toLocaleString('vi-VN', {maximumFractionDigits: 4});

/** Bảng kéo thả để chỉnh tay phương án dự kiến. Server kiểm tra ràng buộc; ở đây chỉ tô gợi ý. */
export function AllocationBoard({plan,onChange,notify}) {
  const [rooms,setRooms]=useState(null);
  const [loadError,setLoadError]=useState('');
  const [type,setType]=useState(''),[gender,setGender]=useState(''),[search,setSearch]=useState('');
  const [dragged,setDragged]=useState(null);
  const [over,setOver]=useState('');
  const [refused,setRefused]=useState(null);
  const [busy,setBusy]=useState(false);

  useEffect(()=>{
    let current=true;
    setRooms(null);setLoadError('');setRefused(null);
    api('GET',`/api/allocation-plans/${plan.code}/board`)
      .then(result=>{if(current)setRooms(result.items);}).catch(err=>{if(current)setLoadError(err.message);});
    return()=>{current=false;};
  },[plan.code]);

  const members=useMemo(()=>{
    const groups=new Map();
    for(const item of plan.details) if(item.room_code) groups.set(item.room_code,[...(groups.get(item.room_code)||[]),item]);
    return groups;
  },[plan.details]);
  const scores=useMemo(()=>new Map((plan.trace.rooms||[]).map(room=>[room.room_code,room.room_similarity_score])),[plan.trace]);

  if(loadError) return <ErrorBanner message={loadError}/>;
  if(!rooms) return <Loading/>;

  const currentGender=room=>members.get(room.room_code)?.[0]?.gender ?? room.gender;
  const isEmpty=room=>!room.occupied_beds&&!members.get(room.room_code)?.length;
  const suits=room=>!dragged||(dragged.room_type_code===room.room_type_code
    &&(dragged.gender===currentGender(room)||(isEmpty(room)&&!!room.can_lend)));
  // Nhiều từ khóa cách nhau bằng dấu phẩy, để xem cùng lúc phòng đi và phòng đến.
  const terms=search.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  const matches=item=>{const text=`${item.full_name} ${item.student_code}`.toLowerCase();return terms.some(term=>text.includes(term));};
  const shown=rooms.filter(room=>(!type||room.room_type_code===type)&&(!gender||currentGender(room)===gender)
    &&(!terms.length||terms.some(term=>room.room_code.toLowerCase().includes(term))||(members.get(room.room_code)||[]).some(matches)));

  async function drop(event,room,other) {
    event.preventDefault();event.stopPropagation();
    const item=dragged;
    setDragged(null);setOver('');
    if(!item||busy||item.room_code===room.room_code) return;
    setBusy(true);setRefused(null);
    try {
      const result=await api('POST',`/api/allocation-plans/${plan.code}/move`,{
        application_code:item.application_code,...(other?{swap_with:other.application_code}:{room_code:room.room_code})
      });
      onChange(result.item);notify(result.message);
    } catch(err) { setRefused({room_code:room.room_code,message:err.message});notify(err.message,'error'); }
    finally { setBusy(false); }
  }
  const target=id=>({
    onDragOver:event=>{event.preventDefault();event.stopPropagation();if(over!==id)setOver(id);}
  });
  const changes=plan.trace.manual_changes||[];

  return <Panel title="4. Chuyển phòng thủ công" subtitle="Kéo một sinh viên sang phòng khác. Thả vào chỗ trống để chuyển, thả lên một sinh viên khác để hoán đổi hai người.">
    <div className="filter-row">
      <Field label="Loại phòng"><select value={type} onChange={e=>setType(e.target.value)}><option value="">Tất cả</option>{[...new Set(rooms.map(x=>x.room_type_code))].sort((a,b)=>a.length-b.length||a.localeCompare(b)).map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
      <Field label="Giới tính"><select value={gender} onChange={e=>setGender(e.target.value)}><option value="">Tất cả</option><option value="NAM">Nam</option><option value="NU">Nữ</option></select></Field>
      <Field label="Tìm sinh viên hoặc phòng" hint="Dùng dấu phẩy để xem nhiều phòng cạnh nhau, ví dụ: B5-101, B6-101"><FilterInput value={search} onChange={setSearch} placeholder="Tên, mã sinh viên, mã phòng"/></Field>
    </div>
    {!!changes.length&&<details className="manual-changes"><summary>Đã chỉnh tay {changes.length} lần. Điểm phương án: thuật toán {score(plan.trace.algorithm_score)} → hiện tại {score(plan.plan_score)}</summary>
      <ol>{changes.map((change,index)=><li key={index}>{change.moves.map(x=>`${x.full_name}: ${x.from} → ${x.to}`).join('; ')}</li>)}</ol></details>}
    <div className={`room-board ${busy?'is-busy':''}`} aria-busy={busy}>
      {shown.map(room=>{
        const list=members.get(room.room_code)||[],left=room.free_beds-list.length,ok=suits(room);
        return <section key={room.room_code} {...target(room.room_code)} onDrop={e=>drop(e,room)}
          className={`room-drop ${dragged?(ok?'can-drop':'no-drop'):''} ${over===room.room_code?'is-over':''}`}>
          <header><div><strong>{room.room_code}</strong><small>{room.room_type_code} · {isEmpty(room)&&room.can_lend?'Trống, dùng chung':label(currentGender(room))}</small></div>
            <div><strong>{room.occupied_beds+list.length}/{room.capacity}</strong><small>{scores.get(room.room_code)==null?'—':`Điểm ${score(scores.get(room.room_code))}`}</small></div></header>
          {refused?.room_code===room.room_code&&<p className="error-box" role="alert">{refused.message}</p>}
          <ul>
            {room.residents.map(x=><li key={x.student_code} className="resident"><strong>{x.full_name}</strong><small>{x.student_code} · đang ở, không chuyển được</small></li>)}
            {list.map(x=><li key={x.application_code} draggable={!busy} {...target(x.application_code)}
              onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',x.student_code);setRefused(null);setDragged(x);}}
              onDragEnd={()=>{setDragged(null);setOver('');}} onDrop={e=>drop(e,room,x)}
              className={`student-card ${dragged?.application_code===x.application_code?'is-dragged':''} ${over===x.application_code&&dragged?.room_code!==room.room_code?'is-over':''} ${matches(x)?'is-match':''}`}>
              <strong>{x.full_name}</strong><small>{x.student_code} · {x.cohort} · {x.hometown_province}</small><small>{x.program||x.faculty}</small>
              <span title="Điểm tương thích với các bạn cùng phòng">{x.compatibility_score==null?'—':score(x.compatibility_score)}</span></li>)}
            {left>0&&<li className="free-slot">Còn {left} chỗ trống</li>}
            {room.maintenance_beds&&<li className="resident"><strong>Giường số {room.maintenance_beds}</strong><small>Đang bảo trì, không xếp được</small></li>}
          </ul>
        </section>;
      })}
    </div>
    {!shown.length&&<Hint>Không có phòng nào khớp bộ lọc.</Hint>}
    <Hint>Mỗi lần chuyển được lưu ngay vào phương án dự kiến và tính lại điểm; giường chỉ được giữ khi bấm Xác nhận phương án. Tạo phương án mới sẽ không mang theo các chỉnh sửa này.</Hint>
  </Panel>;
}
