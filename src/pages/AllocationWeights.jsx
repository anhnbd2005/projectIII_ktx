import React from 'react';
import { Button } from '../components/UI.jsx';

const NAMES = {province:'Cùng tỉnh',commune:'Cùng xã/phường',region:'Cùng vùng',school:'Cùng trường/khoa',program:'Cùng ngành',cohort:'Cùng khóa'};
const round2 = value => Math.round(value*100)/100;
const show = value => value.toLocaleString('vi-VN',{maximumFractionDigits:2});

export const totalWeight = weights => round2(Object.values(weights).reduce((sum,value)=>sum+(Number(value)||0),0));
/** "Cùng tỉnh 28% · Cùng ngành 24% · …" từ trọng số đã lưu (dạng phân số) của một phương án. */
export const describeWeights = weights => Object.entries(weights||{}).filter(([,value])=>value>0)
  .sort((a,b)=>b[1]-a[1]).map(([name,value])=>`${NAMES[name]||name} ${show(round2(value*100))}%`).join(' · ');

/** Sáu ô trọng số (phần trăm). planWeights: trọng số của phương án đang xem, dạng phân số. */
export function AllocationWeights({weights,defaults,planWeights,onChange,disabled}) {
  const total=totalWeight(weights),gap=round2(100-total);
  const fromPlan=planWeights&&Object.fromEntries(Object.keys(defaults).map(name=>[name,round2((planWeights[name]??0)*100)]));
  return <fieldset className="weights" disabled={disabled}>
    <legend>Trọng số tiêu chí ghép phòng (%)</legend>
    <div className="weights-grid">{Object.keys(defaults).map(name=><label key={name}><span>{NAMES[name]||name}</span>
      <input type="number" min="0" max="100" step="any" value={weights[name]} onChange={e=>onChange({...weights,[name]:e.target.value})}/></label>)}</div>
    <div className="weights-foot">
      <strong className={gap?'is-wrong':''} role="status">Tổng {show(total)}%{gap?` — ${gap>0?'cần thêm':'cần bớt'} ${show(Math.abs(gap))}%`:''}</strong>
      <Button variant="link" onClick={()=>onChange({...defaults})}>Về mặc định</Button>
      {fromPlan&&<Button variant="link" onClick={()=>onChange(fromPlan)}>Lấy từ phương án đang xem</Button>}
    </div>
    <small>Đặt 0 để bỏ qua một tiêu chí. Điểm của các phương án khác trọng số không so sánh được với nhau.</small>
  </fieldset>;
}
