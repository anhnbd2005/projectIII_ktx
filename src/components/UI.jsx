import React from 'react';
import { label, dateTime } from '../api.js';

export function Section({title,subtitle,actions,children}) {
  return <section className="section">
    <div className="section-head"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{actions}</div>
    {children}
  </section>;
}
export function Panel({title,subtitle,children,className=''}) {
  return <div className={`panel ${className}`}>{title && <div className="panel-heading"><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>}{children}</div>;
}
export function Field({label:caption,children,hint,required=false}) {
  return <label className="field"><span>{caption}{required && <b className="required"> *</b>}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function Button({children,variant='primary',type='button',className='',...rest}) {
  return <button className={`btn btn-${variant} ${className}`.trim()} type={type} {...rest}>{children}</button>;
}
export function Tag({value}) {
  const positive = ['DAT','TRONG','BINH_THUONG','HOAT_DONG','DANG_MO','DA_THANH_TOAN','DA_HOAN_THANH','CON_HIEU_LUC'];
  const attention = ['CHO_DUYET','CHO_BO_SUNG','GIU_CHO','BAO_TRI','SAP_MO','CHUA_THANH_TOAN','MOI','DA_TIEP_NHAN','DANG_XU_LY','CHO_NHAN_PHONG'];
  const style = positive.includes(value) ? 'good' : attention.includes(value) ? 'wait' : ['KHONG_DAT','SUA_CHUA','QUA_HAN','TU_CHOI','KHAN'].includes(value) ? 'bad' : 'muted';
  return <span className={`tag tag-${style}`}>{label(value)}</span>;
}
export function Empty({message='Chưa có dữ liệu phù hợp'}) {return <div className="empty"><span className="empty-icon">⌁</span><p>{message}</p></div>;}
export function ErrorBanner({message}) {return message ? <p className="error-box" role="alert">{message}</p> : null;}
export function Loading() {return <div className="loading">Đang tải dữ liệu…</div>;}
export function Table({headers,children,empty=false}) {
  return <div className="table-scroll"><table className="table"><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{children}{empty && <tr><td colSpan={headers.length}><Empty/></td></tr>}</tbody></table></div>;
}
export function ActionForm({children,onSubmit,pending=false,submitText='Lưu thông tin',onCancel}) {
  return <form onSubmit={onSubmit}><div className="form-grid">{children}</div><div className="form-actions"><Button type="submit" disabled={pending}>{pending?'Đang lưu…':submitText}</Button>{onCancel && <Button variant="quiet" onClick={onCancel}>Hủy sửa</Button>}</div></form>;
}
export function FilterInput({value,onChange,placeholder='Tìm kiếm…'}) {
  return <input className="search" value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}/>;
}
export function Hint({children}){return <p className="helper">{children}</p>;}
export function TimeCell({value}) {return <span className="nowrap">{dateTime(value)}</span>;}
