import React, { useEffect, useMemo, useState } from 'react';
import { api, asISO, dateTime, dateInputNow, defaultTerm, fromISO, label, money, termLabel } from '../api.js';
import { useResources } from '../hooks.js';
import { ActionForm, Button, Empty, ErrorBanner, Field, FilterInput, Hint, Loading, Panel, Section, Table, Tag } from '../components/UI.jsx';

const buildingDefault = {code:'',name:'',gender_policy:'NAM',floors:5,status:'HOAT_DONG'};
const typeDefault = {code:'',name:'',capacity:4,monthly_fee:0,electricity_allowance:0,water_allowance:0};
const roomDefault = {code:'',building_code:'',room_type_code:'',floor:1,status:'BINH_THUONG',is_shared:1};
const studentDefault = {code:'',full_name:'',email:'',birth_date:'',gender:'NAM',school_code:'',program_code:'',cohort:'',province_code:'',commune_code:'',priority_group:'THUONG',training_score:'',phone:'',initial_password:''};
const roundDefault = {code:'',title:'',semester:1,academic_year:'2026-2027',opens_at:dateInputNow(),closes_at:dateInputNow(14),quota:100,allowed_group:'TAT_CA',status:'SAP_MO',...defaultTerm(1,'2026-2027')};
const options = items=>items.map(x=><option value={x} key={x}>{label(x)}</option>);

function useFormSubmit(notify,reload) {
  const [saving,setSaving]=useState(false);
  async function submit(path,method,payload,onSuccess){
    setSaving(true);
    try{const result=await api(method,path,payload);notify(result.message||'Đã lưu');await reload();onSuccess?.();}
    catch(e){notify(e.message,'error');}finally{setSaving(false);}
  }
  return {saving,submit};
}
export function DashboardPage({user}) {
  const [result,setResult]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{api('GET','/api/dashboard').then(setResult).catch(e=>setError(e.message));},[user.id]);
  if(error)return <ErrorBanner message={error}/>;
  if(!result)return <Loading/>;
  const t=result.totals;
  const isStudent=user.role==='STUDENT';
  const tiles=isStudent ? [
    ['Đợt đang mở',t.rounds_open,'Đợt có thể đăng ký'],
    ['Hồ sơ của tôi',t.my_applications,'Đã nộp trong hệ thống'],
    [t.my_gender==='NU'?'Giường trống cho nữ':t.my_gender==='NAM'?'Giường trống cho nam':'Giường trống',t.beds_free_for_me,
      t.beds_free_by_building?.length ? t.beds_free_by_building.map(b=>`${b.name}: ${b.free}`).join(' · ') : 'Hiện chưa có tòa phù hợp còn chỗ']
  ] : [
    ['Sinh viên',t.students,'Đang được quản lý'],
    ['Tòa nhà',t.buildings,'Danh mục cơ sở vật chất'],
    ['Phòng',t.rooms,'Các phòng đã tạo'],
    ['Giường trống',t.beds_free,'Tổng số giường: '+t.beds_total],
    ['Đợt đang mở',t.rounds_open,'Đang tiếp nhận hồ sơ'],
    ['Chờ xử lý',t.applications_pending,'Hồ sơ chờ duyệt / bổ sung'],
    ['Chờ nhận phòng',t.contracts_waiting,'Hợp đồng đã xếp, sinh viên chưa đến'],
    ['Đang ở',t.contracts_active,t.contracts_expired?`${t.contracts_expired} hợp đồng đã hết hạn, cần thanh lý`:'Hợp đồng còn hiệu lực'],
    ['Hóa đơn quá hạn',t.invoices_overdue,`Yêu cầu sửa chữa đang mở: ${t.requests_open??0}`]
  ];
  return <Section title={`Xin chào, ${user.full_name}!`} subtitle="Tổng quan tình hình đăng ký và sử dụng chỗ ở ký túc xá.">
    <div className="stats-grid">{tiles.map(([title,value,description])=><Panel key={title} className="stat-card"><span className="stat-name">{title}</span><strong className="stat-number">{value}</strong><span className="stat-sub">{description}</span></Panel>)}</div>
    <Panel title="Đợt đăng ký gần đây" subtitle="Chỉ tiêu là mục tiêu tiếp nhận; hồ sơ Đạt chưa đồng nghĩa đã có giường.">
      <Table headers={['Mã đợt','Tên đợt','Đối tượng','Chỉ tiêu','Hồ sơ Đạt','Trạng thái']} empty={!result.rounds.length}>
        {result.rounds.map(r=><tr key={r.code}><td><strong>{r.code}</strong></td><td>{r.title}</td><td>{label(r.allowed_group)}</td><td>{r.quota}</td><td>{r.approved_count}</td><td><Tag value={r.status}/></td></tr>)}
      </Table>
    </Panel>
    <div className="info-row"><div className="info-badge">i</div><p>Hồ sơ được xét duyệt theo từng đợt đăng ký. Việc bố trí giường chỉ có hiệu lực sau khi cán bộ xác nhận phương án phân phòng.</p></div>
  </Section>;
}

export function BuildingsPage({notify}) {
  const {data,loading,error,reload}=useResources(['/api/buildings']);
  const {saving,submit}=useFormSubmit(notify,reload);
  const [form,setForm]=useState(buildingDefault);
  const [editing,setEditing]=useState('');
  const [search,setSearch]=useState('');
  const items=(data['/api/buildings']||[]).filter(x=>`${x.code} ${x.name}`.toLowerCase().includes(search.toLowerCase()));
  function edit(item){setEditing(item.code);setForm({...item});window.scrollTo({top:0,behavior:'smooth'});}
  function reset(){setEditing('');setForm(buildingDefault);}
  return <Section title="Quản lý tòa nhà" subtitle="Quy định giới tính, số tầng và tình trạng hoạt động.">
    <Panel title={editing?`Sửa tòa ${editing}`:'Tạo tòa nhà mới'}>
      <ActionForm pending={saving} submitText={editing?'Cập nhật tòa nhà':'Thêm tòa nhà'} onCancel={editing?reset:null}
        onSubmit={e=>{e.preventDefault();void submit(editing?`/api/buildings/${editing}`:'/api/buildings',editing?'PUT':'POST',form,reset);}}>
        <Field label="Mã tòa" required><input required value={form.code} disabled={!!editing} onChange={e=>setForm({...form,code:e.target.value})} placeholder="Ví dụ: A2"/></Field>
        <Field label="Tên tòa" required><input required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></Field>
        <Field label="Giới tính được phép" required><select value={form.gender_policy} onChange={e=>setForm({...form,gender_policy:e.target.value})}>{options(['NAM','NU'])}</select></Field>
        <Field label="Số tầng" required><input type="number" min="1" max="100" value={form.floors} onChange={e=>setForm({...form,floors:e.target.value})}/></Field>
        <Field label="Trạng thái" required><select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{options(['HOAT_DONG','SUA_CHUA'])}</select></Field>
      </ActionForm>
    </Panel>
    <Panel title="Danh sách tòa nhà" subtitle="Thay đổi giới tính của tòa đã có phòng sẽ bị từ chối để tránh sai dữ liệu.">
      <FilterInput value={search} onChange={setSearch} placeholder="Tìm theo mã hoặc tên tòa"/>
      <ErrorBanner message={error}/>{loading?<Loading/>:<Table headers={['Mã tòa','Tên tòa','Giới tính','Số tầng','Số phòng','Giường (trống / tổng)','Trạng thái','Thao tác']} empty={!items.length}>
        {items.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.name}</td><td>{label(x.gender_policy)}</td><td>{x.floors}</td><td>{x.room_count??0}</td><td>{x.free_bed_count??0} / {x.bed_count??0}</td><td><Tag value={x.status}/></td><td><Button variant="link" onClick={()=>edit(x)}>Sửa</Button></td></tr>)}
      </Table>}
    </Panel>
  </Section>;
}

export function RoomTypesPage({notify}) {
  const {data,loading,error,reload}=useResources(['/api/room-types']);
  const {saving,submit}=useFormSubmit(notify,reload);
  const [form,setForm]=useState(typeDefault);
  const [editing,setEditing]=useState('');
  function reset(){setForm(typeDefault);setEditing('');}
  const items=data['/api/room-types']||[];
  return <Section title="Quản lý loại phòng" subtitle="Loại phòng xác định sức chứa và phí lưu trú; định mức điện nước mới là thông số, chưa phải đơn giá.">
    <Panel title={editing?`Sửa loại phòng ${editing}`:'Thêm loại phòng'}>
      <ActionForm pending={saving} submitText={editing?'Cập nhật':'Thêm loại phòng'} onCancel={editing?reset:null} onSubmit={e=>{e.preventDefault();void submit(editing?`/api/room-types/${editing}`:'/api/room-types',editing?'PUT':'POST',form,reset);}}>
        <Field label="Mã loại phòng" required><input value={form.code} required disabled={!!editing} onChange={e=>setForm({...form,code:e.target.value})} placeholder="P6"/></Field>
        <Field label="Tên loại phòng" required><input value={form.name} required onChange={e=>setForm({...form,name:e.target.value})}/></Field>
        <Field label="Sức chứa (giường)" required><input type="number" min="1" max="30" value={form.capacity} onChange={e=>setForm({...form,capacity:e.target.value})}/></Field>
        <Field label="Phí phòng / sinh viên / tháng" required><input type="number" min="0" value={form.monthly_fee} onChange={e=>setForm({...form,monthly_fee:e.target.value})}/></Field>
        <Field label="Định mức điện / người (kWh)"><input type="number" min="0" value={form.electricity_allowance} onChange={e=>setForm({...form,electricity_allowance:e.target.value})}/></Field>
        <Field label="Định mức nước / người (m³)"><input type="number" min="0" value={form.water_allowance} onChange={e=>setForm({...form,water_allowance:e.target.value})}/></Field>
      </ActionForm>
      <Hint>Định mức điện, nước được thiết lập theo loại phòng; đơn giá áp dụng được quản lý theo từng thời kỳ.</Hint>
    </Panel>
    <Panel title="Các loại phòng đã thiết lập"><ErrorBanner message={error}/>{loading?<Loading/>:<Table headers={['Mã','Loại phòng','Sức chứa','Phí tháng','ĐM điện','ĐM nước','Thao tác']} empty={!items.length}>
      {items.map(x=><tr key={x.code}><td><strong>{x.code}</strong></td><td>{x.name}</td><td>{x.capacity}</td><td>{money(x.monthly_fee)}</td><td>{x.electricity_allowance} kWh/người</td><td>{x.water_allowance} m³/người</td><td><Button variant="link" onClick={()=>{setForm({...x});setEditing(x.code);window.scrollTo({top:0,behavior:'smooth'});}}>Sửa</Button></td></tr>)}
    </Table>}</Panel>
  </Section>;
}

export function RoomsPage({notify}) {
  const paths=['/api/buildings','/api/room-types','/api/rooms'];
  const {data,loading,error,reload}=useResources(paths);
  const buildings=data['/api/buildings']||[],types=data['/api/room-types']||[],rooms=data['/api/rooms']||[];
  const [form,setForm]=useState(roomDefault),[editing,setEditing]=useState('');
  const [selected,setSelected]=useState('');
  const [beds,setBeds]=useState([]),[bedsError,setBedsError]=useState('');
  const [bedCode,setBedCode]=useState(''),[bedNumber,setBedNumber]=useState('');
  const [busyBed,setBusyBed]=useState(false);
  const {saving,submit}=useFormSubmit(notify,reload);
  useEffect(()=>{if(!selected&&rooms.length)setSelected(rooms[0].code);},[rooms.length,selected]);
  async function fetchBeds(room){if(!room)return;try{const x=await api('GET',`/api/beds?room=${encodeURIComponent(room)}`);setBeds(x.items);setBedsError('');}catch(e){setBedsError(e.message);}}
  useEffect(()=>{void fetchBeds(selected);},[selected]);
  function reset(){setForm(roomDefault);setEditing('');}
  async function createBed(e){e.preventDefault();setBusyBed(true);try{const x=await api('POST','/api/beds',{room_code:selected,code:bedCode,bed_number:bedNumber});notify(x.message);setBedCode('');setBedNumber('');await fetchBeds(selected);await reload();}catch(e){notify(e.message,'error');}finally{setBusyBed(false);}}
  async function toggleBed(b){setBusyBed(true);try{const x=await api('PATCH',`/api/beds/${b.code}`,{status:b.status==='TRONG'?'BAO_TRI':'TRONG'});notify(x.message);await fetchBeds(selected);await reload();}catch(e){notify(e.message,'error');}finally{setBusyBed(false);}}
  const current=rooms.find(x=>x.code===selected);
  return <Section title="Phòng & giường" subtitle="Theo dõi tình trạng khai thác của từng phòng và từng giường.">
    <Panel title={editing?`Sửa phòng ${editing}`:'Tạo phòng mới'}>
      <ActionForm pending={saving} submitText={editing?'Cập nhật phòng':'Thêm phòng'} onCancel={editing?reset:null} onSubmit={e=>{e.preventDefault();void submit(editing?`/api/rooms/${editing}`:'/api/rooms',editing?'PUT':'POST',form,reset);}}>
        <Field label="Mã phòng" required><input required disabled={!!editing} placeholder="B5-103" value={form.code} onChange={e=>setForm({...form,code:e.target.value})}/></Field>
        <Field label="Tòa nhà" required><select required value={form.building_code} onChange={e=>setForm({...form,building_code:e.target.value})}><option value="">Chọn tòa</option>{buildings.map(x=><option key={x.code} value={x.code}>{x.code} · {x.name}</option>)}</select></Field>
        <Field label="Loại phòng" required><select required value={form.room_type_code} onChange={e=>setForm({...form,room_type_code:e.target.value})}><option value="">Chọn loại</option>{types.map(x=><option key={x.code} value={x.code}>{x.name} · {x.capacity} giường</option>)}</select></Field>
        <Field label="Tầng" required><input type="number" min="1" max="100" value={form.floor} onChange={e=>setForm({...form,floor:e.target.value})}/></Field>
        <Field label="Trạng thái" required><select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{options(['BINH_THUONG','BAO_TRI'])}</select></Field>
        <Field label="Giới tính khi phòng trống" required hint="Phòng dùng chung chỉ được gán cho giới kia khi giới đó thiếu phòng."><select value={form.is_shared} onChange={e=>setForm({...form,is_shared:Number(e.target.value)})}><option value={1}>Dùng chung nam và nữ</option><option value={0}>Chỉ theo giới tính của tòa</option></select></Field>
      </ActionForm>
    </Panel>
    <Panel title="Danh sách phòng"><ErrorBanner message={error}/>{loading?<Loading/>:<Table headers={['Phòng','Tòa','Loại phòng','Tầng','Giường (trống / sức chứa)','Trạng thái','Thao tác']} empty={!rooms.length}>
      {rooms.map(x=><tr key={x.code} className={selected===x.code?'row-selected':''}><td><strong>{x.code}</strong></td><td>{x.building_name}<small className="subcell">{label(x.current_gender)}{x.occupied_beds?'':x.is_shared?' · dùng chung':' · cố định'}</small></td><td>{x.room_type_name}</td><td>{x.floor}</td><td><strong>{x.free_beds} / {x.capacity}</strong> trống<br/><small>{x.occupied_beds} đang ở hoặc giữ chỗ · {x.total_beds} giường đã tạo{x.available_beds!==x.free_beds?` · ${x.available_beds} có thể xếp (phòng/tòa đang bảo trì)`:''}</small></td><td><Tag value={x.status}/></td><td className="actions"><Button variant="link" onClick={()=>setSelected(x.code)}>Xem giường</Button><Button variant="link" onClick={()=>{setEditing(x.code);setForm({...x});window.scrollTo({top:0,behavior:'smooth'});}}>Sửa</Button></td></tr>)}
    </Table>}</Panel>
    <Panel title={current?`Giường của phòng ${current.code}`:'Chọn phòng để xem giường'} subtitle={current?`Loại ${current.room_type_name} · tối đa ${current.capacity} giường`:''}>
      {current && <>
        <ErrorBanner message={bedsError}/>
        <div className="bed-grid">{beds.map(x=><div className={`bed-item ${x.status==='BAO_TRI'?'bed-maintenance':''}`} key={x.code}><div><strong>{x.code}</strong><span>Số hiệu {x.bed_number}</span></div><Tag value={x.status}/>{['TRONG','BAO_TRI'].includes(x.status) && <Button variant="outline" disabled={busyBed} onClick={()=>toggleBed(x)}>{x.status==='TRONG'?'Đưa bảo trì':'Mở lại'}</Button>}</div>)}</div>
        {!beds.length && <Empty message="Chưa có giường. Hãy thêm giường vào phòng."/>}
        <form onSubmit={createBed} className="inline-form">
          <Field label="Mã giường" required><input required placeholder={`${current.code}-1`} value={bedCode} onChange={e=>setBedCode(e.target.value)}/></Field>
          <Field label="Số hiệu" required><input type="number" min="1" required value={bedNumber} onChange={e=>setBedNumber(e.target.value)}/></Field>
          <Button type="submit" disabled={busyBed||beds.length>=current.capacity}>Thêm giường</Button>
        </form>
        <Hint>Phòng có thể được tạo trước, sau đó tạo từng giường. Không cho phép vượt sức chứa loại phòng.</Hint>
      </>}
    </Panel>
  </Section>;
}

export function StudentsPage({notify}) {
  const {data,loading,error,reload}=useResources(['/api/students']);
  const catalog=useResources(['/api/catalog/schools','/api/catalog/programs','/api/catalog/provinces']);
  const {saving,submit}=useFormSubmit(notify,reload);
  const [form,setForm]=useState(studentDefault),[editing,setEditing]=useState(''),[search,setSearch]=useState('');
  const communesPath=form.province_code?`/api/catalog/communes?province=${form.province_code}`:'';
  const communes=useResources(communesPath?[communesPath]:[]);
  const schools=catalog.data['/api/catalog/schools']||[],provinces=catalog.data['/api/catalog/provinces']||[];
  const programs=(catalog.data['/api/catalog/programs']||[]).filter(x=>x.school_code===form.school_code);
  // Hồ sơ cũ chưa gắn danh mục: cho cán bộ thấy chữ đã nhập để chọn lại.
  const oldValue=(code,value)=>editing&&!code&&value?`Đang ghi: ${value}`:undefined;
  const items=(data['/api/students']||[]).filter(x=>`${x.code} ${x.full_name} ${x.email}`.toLowerCase().includes(search.toLowerCase()));
  function reset(){setForm(studentDefault);setEditing('');}
  return <Section title="Quản lý sinh viên" subtitle="Sinh viên được tạo cùng tài khoản đăng nhập, thông tin quê quán và nhóm đối tượng đăng ký.">
    <Panel title={editing?`Cập nhật ${editing}`:'Thêm sinh viên'}>
      <ActionForm pending={saving} onCancel={editing?reset:null} submitText={editing?'Lưu thay đổi':'Thêm sinh viên và tài khoản'} onSubmit={e=>{e.preventDefault();void submit(editing?`/api/students/${editing}`:'/api/students',editing?'PUT':'POST',form,reset);}}>
        <Field label="Mã sinh viên" required><input required disabled={!!editing} value={form.code} onChange={e=>setForm({...form,code:e.target.value})} placeholder="SV004"/></Field>
        <Field label="Họ tên" required><input required value={form.full_name} onChange={e=>setForm({...form,full_name:e.target.value})}/></Field>
        <Field label="Email đăng nhập" required><input type="email" required value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/></Field>
        {!editing && <Field label="Mật khẩu ban đầu" required><input type="password" required minLength={10} autoComplete="new-password" value={form.initial_password} onChange={e=>setForm({...form,initial_password:e.target.value})}/></Field>}
        <Field label="Giới tính" required><select value={form.gender} onChange={e=>setForm({...form,gender:e.target.value})}>{options(['NAM','NU'])}</select></Field>
        <Field label="Ngày sinh"><input type="date" value={form.birth_date||''} onChange={e=>setForm({...form,birth_date:e.target.value})}/></Field>
        <Field label="Trường / Khoa" required hint={oldValue(form.school_code,form.faculty)}><select required value={form.school_code||''} onChange={e=>setForm({...form,school_code:e.target.value,program_code:''})}><option value="">Chọn trường/khoa</option>{schools.map(x=><option key={x.code} value={x.code}>{x.name}</option>)}</select></Field>
        <Field label="Ngành học (nếu có)" hint={oldValue(form.program_code,form.program)}><select disabled={!form.school_code} value={form.program_code||''} onChange={e=>setForm({...form,program_code:e.target.value})}><option value="">{form.school_code?'Chưa xác định':'Chọn trường/khoa trước'}</option>{programs.map(x=><option key={x.code} value={x.code}>{x.code} · {x.name}</option>)}</select></Field>
        <Field label="Khóa" required><input required placeholder="K70" value={form.cohort} onChange={e=>setForm({...form,cohort:e.target.value})}/></Field>
        <Field label="Quê quán (tỉnh/thành)" required hint={oldValue(form.province_code,form.hometown_province)}><select required value={form.province_code||''} onChange={e=>setForm({...form,province_code:e.target.value,commune_code:''})}><option value="">Chọn tỉnh/thành</option>{provinces.map(x=><option key={x.code} value={x.code}>{x.name}</option>)}</select></Field>
        <Field label="Xã / phường (nếu có)"><select disabled={!form.province_code} value={form.commune_code||''} onChange={e=>setForm({...form,commune_code:e.target.value})}><option value="">{form.province_code?'Chưa xác định':'Chọn tỉnh/thành trước'}</option>{(communes.data[communesPath]||[]).map(x=><option key={x.code} value={x.code}>{x.name}</option>)}</select></Field>
        <Field label="Nhóm đối tượng" required><select value={form.priority_group} onChange={e=>setForm({...form,priority_group:e.target.value})}>{options(['THUONG','UT1','UT2','UT3'])}</select></Field>
        <Field label="Điểm rèn luyện (nếu có)"><input type="number" min="0" max="100" value={form.training_score??''} onChange={e=>setForm({...form,training_score:e.target.value})} placeholder="Để trống nếu chưa có"/></Field>
        <Field label="Số điện thoại"><input value={form.phone||''} onChange={e=>setForm({...form,phone:e.target.value})}/></Field>
      </ActionForm>
      <ErrorBanner message={catalog.error||communes.error}/>
      <Hint>Nhóm đối tượng được sử dụng để áp dụng điều kiện tiếp nhận của từng đợt đăng ký.</Hint>
    </Panel>
    <Panel title="Danh sách sinh viên" subtitle="Bạn có thể tìm theo mã sinh viên, họ tên hoặc email."><FilterInput value={search} onChange={setSearch}/><ErrorBanner message={error}/>{loading?<Loading/>:<Table headers={['Mã SV','Họ tên','Giới tính','Trường, ngành / Khóa','Quê quán','Đối tượng','Thao tác']} empty={!items.length}>
      {items.map(x=><tr key={x.code}><td><strong>{x.code}</strong><small className="subcell">{x.email}</small></td><td>{x.full_name}</td><td>{label(x.gender)}</td><td>{x.faculty}<small className="subcell">{x.program?`${x.program} · `:''}{x.cohort}</small></td><td>{x.hometown_province}{x.commune_name&&<small className="subcell">{x.commune_name}</small>}</td><td>{label(x.priority_group)}</td><td><Button variant="link" onClick={()=>{setForm({...x,initial_password:''});setEditing(x.code);window.scrollTo({top:0,behavior:'smooth'});}}>Sửa</Button></td></tr>)}
    </Table>}</Panel>
  </Section>;
}

export function RoundsPage({notify}) {
  const {data,loading,error,reload}=useResources(['/api/rounds']);
  const {saving,submit}=useFormSubmit(notify,reload);
  const [form,setForm]=useState(roundDefault),[editing,setEditing]=useState('');
  const items=data['/api/rounds']||[];
  const locked=!!editing && !!items.find(x=>x.code===editing)?.applications_count;
  const termLocked=!!editing && !!items.find(x=>x.code===editing)?.contracts_count;
  // Đổi học kỳ / năm học → điền lại thời hạn hợp đồng mặc định của kỳ đó.
  const setPeriod=(key,value)=>{const next={...form,[key]:value};setForm({...next,...(termLocked?{}:defaultTerm(next.semester,next.academic_year))});};
  function reset(){setEditing('');setForm({...roundDefault,opens_at:dateInputNow(),closes_at:dateInputNow(14)});}
  const toBackend = x => ({...x,opens_at:asISO(x.opens_at),closes_at:asISO(x.closes_at)});
  const edit = x=>{setEditing(x.code);setForm({...x,opens_at:fromISO(x.opens_at),closes_at:fromISO(x.closes_at)});window.scrollTo({top:0,behavior:'smooth'});};
  const changeStatus=async (item,status)=>{
    if (status==='DA_DONG' && !window.confirm('Đóng đợt sẽ không cho sinh viên nộp thêm hồ sơ. Bạn có chắc không?')) return;
    const payload={...item,status};
    const result=await (async()=>{try{return await api('PUT',`/api/rounds/${item.code}`,payload);}catch(e){notify(e.message,'error');return null;}})();
    if(result){notify(result.message);await reload();}
  };
  return <Section title="Quản lý đợt đăng ký" subtitle="Chỉ tiêu là số chỗ của đợt; hồ sơ Đạt được xét phân phòng sau khi đợt đóng.">
    <Panel title={editing?`Sửa đợt ${editing}`:'Tạo đợt đăng ký'}>
      <ActionForm pending={saving} submitText={editing?'Cập nhật đợt':'Tạo đợt mới'} onCancel={editing?reset:null}
        onSubmit={e=>{e.preventDefault();void submit(editing?`/api/rounds/${editing}`:'/api/rounds',editing?'PUT':'POST',toBackend(form),reset);}}>
        <Field label="Mã đợt" required><input required value={form.code} disabled={!!editing} placeholder="DOT-K70-1" onChange={e=>setForm({...form,code:e.target.value})}/></Field>
        <Field label="Tên đợt" required><input required value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></Field>
        <Field label="Năm học" required><input required disabled={locked} placeholder="2026-2027" value={form.academic_year} onChange={e=>setPeriod('academic_year',e.target.value)}/></Field>
        <Field label="Học kỳ" required><select value={form.semester} disabled={locked} onChange={e=>setPeriod('semester',Number(e.target.value))}><option value="1">Học kỳ 1</option><option value="2">Học kỳ 2</option><option value="3">Học kỳ hè</option></select></Field>
        <Field label="Đối tượng được đăng ký" required><select value={form.allowed_group} disabled={locked} onChange={e=>setForm({...form,allowed_group:e.target.value})}>{options(['TAT_CA','UT1','UT2','UT3','THUONG'])}</select></Field>
        <Field label="Chỉ tiêu" required><input type="number" required min="1" disabled={locked} value={form.quota} onChange={e=>setForm({...form,quota:e.target.value})}/></Field>
        <Field label="Mở từ" required><input type="datetime-local" required disabled={locked} value={form.opens_at} onChange={e=>setForm({...form,opens_at:e.target.value})}/></Field>
        <Field label="Đóng lúc" required><input type="datetime-local" required value={form.closes_at} onChange={e=>setForm({...form,closes_at:e.target.value})}/></Field>
        <Field label="Trạng thái"><select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>{options(['SAP_MO','DANG_MO','DA_DONG'])}</select></Field>
        <Field label="Hợp đồng từ tháng" required hint="Tự điền theo học kỳ; sửa nếu kỳ ở thực tế khác."><input type="month" required disabled={termLocked} value={form.term_start||''} onChange={e=>setForm({...form,term_start:e.target.value})}/></Field>
        <Field label="Hợp đồng đến tháng" required hint="Tính tiền phòng theo tháng trong khoảng này."><input type="month" required disabled={termLocked} value={form.term_end||''} onChange={e=>setForm({...form,term_end:e.target.value})}/></Field>
      </ActionForm>
      {locked&&<Hint>Đợt đã có hồ sơ: khóa chỉ tiêu, đối tượng, kỳ và ngày mở để bảo đảm công bằng. Bạn vẫn có thể cập nhật hạn đóng và trạng thái.{termLocked?' Đợt đã có hợp đồng nên thời hạn hợp đồng cũng bị khóa.':''}</Hint>}
    </Panel>
    <Panel title="Danh sách đợt"><ErrorBanner message={error}/>{loading?<Loading/>:<Table headers={['Đợt','Thời gian','Nhóm đăng ký','Hồ sơ Đạt / chỉ tiêu','Trạng thái','Thao tác']} empty={!items.length}>
      {items.map(x=><tr key={x.code}><td><strong>{x.title}</strong><small className="subcell">{x.code} · HK{x.semester} {x.academic_year}</small></td><td>{dateTime(x.opens_at)}<small className="subcell">Đến: {dateTime(x.closes_at)}</small><small className="subcell">Hợp đồng: {termLabel(x.term_start,x.term_end)}</small></td><td>{label(x.allowed_group)}</td><td><strong>{x.approved_count}/{x.quota}</strong><small className="subcell">{x.applications_count} hồ sơ đã nộp</small></td><td><Tag value={x.status}/></td><td className="actions"><Button variant="link" onClick={()=>edit(x)}>Sửa</Button>{x.status==='SAP_MO'&&<Button variant="link" onClick={()=>changeStatus(x,'DANG_MO')}>Mở đợt</Button>}{x.status==='DANG_MO'&&<Button variant="link" onClick={()=>changeStatus(x,'DA_DONG')}>Đóng đợt</Button>}</td></tr>)}
    </Table>}</Panel>
    <div className="info-row"><div className="info-badge">i</div><p>Đóng đợt sẽ ngừng tiếp nhận hồ sơ mới. Sau khi hoàn tất xét duyệt, cán bộ tạo và kiểm tra phương án tại chức năng <strong>Phân phòng</strong>.</p></div>
  </Section>;
}
