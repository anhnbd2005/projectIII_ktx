import React, { useEffect, useState } from 'react';
import { api, auditActions, auditDetail, auditEntities, label, dateTime } from './api.js';
import { Button, ErrorBanner, Field, Panel, Section, Table } from './components/UI.jsx';
import { BuildingsPage, RoomTypesPage, RoomsPage, StudentsPage, RoundsPage, DashboardPage } from './pages/AdminBasics.jsx';
import { ApplicationReviewPage, StudentRegistrationPage } from './pages/Applications.jsx';
import { AllocationPage } from './pages/Allocation.jsx';
import { OperationsPage, StudentServicesPage } from './pages/Operations.jsx';
import { ContractsPage } from './pages/Contracts.jsx';
import hustLogo from './assets/hust-logo.png';

function Login({onSuccess}) {
  const [portal,setPortal]=useState('STUDENT');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const submit = async e => {
    e.preventDefault();setBusy(true);setError('');
    try {const result=await api('POST','/api/auth/login',{email,password,portal});onSuccess(result.user);} catch(err){setError(err.message);} finally{setBusy(false);}
  };
  return <main className="login-bg">
    <div className="login-shell">
      <section className="login-side">
        <div className="login-institution"><img src={hustLogo} alt="Logo Đại học Bách khoa Hà Nội"/><div><strong>ĐẠI HỌC BÁCH KHOA HÀ NỘI</strong><span>HANOI UNIVERSITY OF SCIENCE AND TECHNOLOGY</span></div></div>
        <div className="login-side-content"><h2>Hệ thống quản lý<br/>ký túc xá</h2></div>
      </section>
      <section className="login-card">
        <div className="login-mobile-brand"><img src={hustLogo} alt=""/><strong>ĐẠI HỌC BÁCH KHOA HÀ NỘI</strong></div>
        <h1>Đăng nhập</h1>
        <p className="login-intro">Bạn là ai?</p>
        <div className="login-audiences" role="tablist" aria-label="Chọn cổng đăng nhập">
          {[['STUDENT','Sinh viên'],['MANAGEMENT','Cán bộ quản lý'],['OPERATIONS','Vận hành – kế toán']].map(([id,title])=><button type="button" role="tab" aria-selected={portal===id} className={portal===id?'active':''} key={id} onClick={()=>{setPortal(id);setError('');}}>{title}</button>)}
        </div>
        <form onSubmit={submit} className="login-form">
          <label className="field"><span>Email</span><input type="email" required autoComplete="username" placeholder="name@hust.edu.vn" value={email} onChange={e=>setEmail(e.target.value)}/></label>
          <label className="field"><span>Mật khẩu</span><input type="password" required autoComplete="current-password" placeholder="Nhập mật khẩu" value={password} onChange={e=>setPassword(e.target.value)}/></label>
          <ErrorBanner message={error}/>
          <Button type="submit" disabled={busy} className="btn-block">{busy?'Đang đăng nhập…':'Đăng nhập'}</Button>
        </form>
      </section>
    </div>
    <footer className="login-footer">© 2026 Đại học Bách khoa Hà Nội · Hệ thống quản lý ký túc xá</footer>
  </main>;
}

function ChangePasswordPage({onDone}) {
  const [current,setCurrent]=useState('');
  const [next,setNext]=useState('');
  const [confirm,setConfirm]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function submit(e) {
    e.preventDefault();
    if (next !== confirm) { setError('Xác nhận mật khẩu mới chưa khớp'); return; }
    setBusy(true);setError('');
    try {
      await api('POST','/api/auth/change-password',{old_password:current,new_password:next});
      onDone();
    } catch(e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <Section title="Đổi mật khẩu" subtitle="Sau khi đổi thành công, hệ thống sẽ đăng xuất tất cả các phiên để bảo vệ tài khoản.">
    <Panel title="Bảo mật tài khoản">
      <form onSubmit={submit} className="form-grid">
        <Field label="Mật khẩu hiện tại" required><input required type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)}/></Field>
        <Field label="Mật khẩu mới (tối thiểu 10 ký tự)" required><input required type="password" minLength={10} autoComplete="new-password" value={next} onChange={e=>setNext(e.target.value)}/></Field>
        <Field label="Nhập lại mật khẩu mới" required><input required type="password" minLength={10} autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></Field>
        <div className="form-actions"><Button type="submit" disabled={busy}>{busy?'Đang cập nhật…':'Đổi mật khẩu'}</Button></div>
      </form>
      <ErrorBanner message={error}/>
    </Panel>
  </Section>;
}
function AuditPage() {
  const [items,setItems]=useState([]),[hasMore,setHasMore]=useState(false);
  const [entity,setEntity]=useState(''),[search,setSearch]=useState(''),[query,setQuery]=useState('');
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function load(before){
    setBusy(true);setError('');
    try{
      const params=new URLSearchParams({limit:'50'});
      if(entity)params.set('entity',entity);if(query)params.set('q',query);if(before)params.set('before',before);
      const r=await api('GET',`/api/audit?${params}`);
      setItems(prev=>before?[...prev,...r.items]:r.items);setHasMore(r.has_more);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  useEffect(()=>{void load();},[entity,query]);
  return <Section title="Nhật ký thao tác" subtitle="Theo dõi ai đã thay đổi gì: dữ liệu, xét duyệt, phân phòng, hợp đồng, hóa đơn.">
    <Panel title="Hoạt động"><ErrorBanner message={error}/>
      <form className="filter-row" onSubmit={e=>{e.preventDefault();setQuery(search.trim());}}>
        <Field label="Loại dữ liệu"><select value={entity} onChange={e=>setEntity(e.target.value)}><option value="">Tất cả</option>{Object.entries(auditEntities).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Tìm theo mã hoặc email người thực hiện"><input value={search} onChange={e=>setSearch(e.target.value)} onBlur={()=>setQuery(search.trim())} placeholder="VD: HS-DEMO-01, canbo@ktx.local"/></Field>
      </form>
      <Table headers={['Thời điểm','Người thực hiện','Thao tác','Đối tượng','Chi tiết']} empty={!items.length&&!busy}>
        {items.map(a=><tr key={a.id}>
          <td className="nowrap">{dateTime(a.occurred_at)}</td>
          <td>{a.actor_name||'—'}<small className="subcell">{a.actor_email?`${a.actor_email} · ${label(a.actor_role)}`:'Hệ thống'}</small></td>
          <td>{auditActions[a.action]||a.action}</td>
          <td><strong>{a.entity_code}</strong><small className="subcell">{auditEntities[a.entity_type]||a.entity_type}</small></td>
          <td>{auditDetail(a.metadata)}</td>
        </tr>)}
      </Table>
      {hasMore&&<div className="form-actions"><Button variant="outline" disabled={busy} onClick={()=>load(items.at(-1)?.id)}>{busy?'Đang tải…':'Xem thêm'}</Button></div>}
    </Panel>
  </Section>;
}

const commonMenu = [
  ['dashboard','Tổng quan','◫'], ['buildings','Tòa nhà','▥'],
  ['types','Loại phòng','◈'], ['rooms','Phòng & giường','▦'],
  ['students','Sinh viên','♙'], ['rounds','Đợt đăng ký','▣'],
  ['applications','Xét duyệt hồ sơ','✓'], ['allocation','Phân phòng','⇄'], ['contracts','Hợp đồng lưu trú','▤'],
  ['audit','Nhật ký thao tác','⌗']
];
const studentMenu = [['dashboard','Tổng quan','◫'],['apply','Đăng ký nội trú','✎'],['services','Dịch vụ nội trú','⌂']];
const operationsMenu = [['dashboard','Vận hành – kế toán','▤']];
function Layout({user,onLogout,children,view,setView}) {
  const isManager=['ADMIN','MANAGER'].includes(user.role);
  const isOperations=['OPERATOR','TECHNICIAN','ACCOUNTANT'].includes(user.role);
  const menu=isManager?commonMenu:isOperations?operationsMenu:studentMenu;
  return <div className="app-layout">
    <aside className="sidebar">
      <div className="brand"><span className="sidebar-logo"><img src={hustLogo} alt="Logo HUST"/></span><span>QUẢN LÝ KÝ TÚC XÁ<small>ĐẠI HỌC BÁCH KHOA HÀ NỘI</small></span></div>
      <div className="nav-caption">NGHIỆP VỤ</div>
      <nav className="navigation" aria-label="Điều hướng chính">{menu.map(([id,title,icon])=><button className={`nav-item ${view===id?'active':''}`} type="button" key={id} onClick={()=>setView(id)}><span className="nav-icon">{icon}</span>{title}</button>)}</nav>
      <div className="sidebar-bottom"><span className="mini-dot"/> Hệ thống quản lý nội trú</div>
    </aside>
    <div className="workspace"><header className="topbar"><div><span className="breadcrumb">ĐẠI HỌC BÁCH KHOA HÀ NỘI</span><span className="topbar-separator">/</span><strong>{view==='account'?'Đổi mật khẩu':(menu.find(m=>m[0]===view)?.[1]||'Hệ thống')}</strong></div><div className="top-actions"><span className="user-avatar">{(user.full_name||'U').slice(0,1).toUpperCase()}</span><div className="user-lines"><strong>{user.full_name}</strong><small>{label(user.role)}</small></div><Button variant="outline" onClick={()=>setView('account')}>Tài khoản</Button><Button variant="outline" onClick={onLogout}>Đăng xuất</Button></div></header>
      <div className="mobile-nav">{menu.map(([id,title])=><button key={id} type="button" onClick={()=>setView(id)} className={view===id?'active':''}>{title}</button>)}</div>
      <main className="content">{children}</main>
      <footer className="footer">Hệ thống quản lý ký túc xá · Đại học Bách khoa Hà Nội</footer>
    </div>
  </div>;
}
export default function App(){
  const [user,setUser]=useState(null);
  const [ready,setReady]=useState(false);
  const [view,setView]=useState('dashboard');
  const [toast,setToast]=useState(null);
  useEffect(()=>{api('GET','/api/auth/me').then(x=>setUser(x.user)).catch(()=>{}).finally(()=>setReady(true));},[]);
  useEffect(()=>{if(!toast)return;const id=setTimeout(()=>setToast(null),4500);return()=>clearTimeout(id);},[toast]);
  function notify(message,kind='success'){setToast({message,kind,id:Date.now()});}
  async function logout(){try{await api('POST','/api/auth/logout',{});}catch{}setUser(null);setView('dashboard');}
  if(!ready)return <div className="app-loading">Đang mở hệ thống KTX…</div>;
  if(!user)return <Login onSuccess={x=>{setUser(x);setView('dashboard');}}/>;
  const canManage=['ADMIN','MANAGER'].includes(user.role);
  const canOperate=['OPERATOR','TECHNICIAN','ACCOUNTANT'].includes(user.role);
  const props={notify};
  let page;
  if(view==='account')page=<ChangePasswordPage onDone={()=>{setUser(null);setView('dashboard');}}/>;
  else if(view==='audit'&&canManage)page=<AuditPage/>;
  else if(view==='dashboard')page=canOperate?<OperationsPage {...props}/>:<DashboardPage user={user}/>;
  else if(view==='services'&&user.role==='STUDENT')page=<StudentServicesPage {...props}/>;
  else if(!canManage&&!canOperate)page=<StudentRegistrationPage {...props} user={user}/>;
  else if(view==='buildings')page=<BuildingsPage {...props}/>;
  else if(view==='types')page=<RoomTypesPage {...props}/>;
  else if(view==='rooms')page=<RoomsPage {...props}/>;
  else if(view==='students')page=<StudentsPage {...props}/>;
  else if(view==='rounds')page=<RoundsPage {...props}/>;
  else if(view==='applications')page=<ApplicationReviewPage {...props}/>;
  else if(view==='allocation')page=<AllocationPage {...props}/>;
  else if(view==='contracts')page=<ContractsPage {...props}/>;
  else page=<DashboardPage user={user}/>;
  return <Layout user={user} onLogout={logout} view={view} setView={setView}>{page}{toast && <div className={`toast ${toast.kind==='error'?'toast-error':''}`} role="status">{toast.message}</div>}</Layout>;
}
