import { AlertCircle, Archive, Layers, ArchiveRestore, ArrowDownLeft, ArrowDownToLine, ArrowLeftRight, BadgePercent, CreditCard,
  Eye, FileText, Gift, History, Inbox, LoaderCircle, Pencil, Plus, Printer, ShoppingBag, Trash2, Undo2, X } from 'lucide-react';
import { Select as AntSelect } from 'antd';
import { searchOptionSort } from './search-ranking.jsx';
import { Children, Fragment, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { useModalDraft } from './modal-draft.js';

export const roleNames = { admin: 'Administrator', seller: 'Sotuvchi', warehouse: 'Omborchi' };
export const paymentNames = { cash: 'Naqd', card: 'Karta', transfer: 'O‘tkazma', bank: 'Bank o‘tkazmasi' };
const numberFormat = new Intl.NumberFormat('uz-UZ', { maximumFractionDigits: 3 });
const tashkentDate = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  hourCycle: 'h23', timeZone: 'Asia/Tashkent',
});
const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const shortMonths = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];

function dateParts(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Object.fromEntries(tashkentDate.formatToParts(date).map(part => [part.type, part.value]));
}

export const number = value => numberFormat.format(Number(value) || 0);
export const money = value => `${number(value)} so‘m`;

export function dateTime(value) {
  const parts = value ? dateParts(value) : null;
  if (!parts) return '—';
  return `${Number(parts.day)}-${shortMonths[Number(parts.month) - 1]} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

export function dateTimeNumeric(value) {
  const parts = value ? dateParts(value) : null;
  if (!parts) return '—';
  return `${parts.day}.${parts.month}.${parts.year}, ${parts.hour}:${parts.minute}`;
}

export function dateShort(value) {
  const parts = value ? dateParts(value) : null;
  return parts ? `${Number(parts.day)}-${shortMonths[Number(parts.month) - 1]}` : '—';
}

export function dateLong(value) {
  const parts = value ? dateParts(value) : null;
  return parts ? `${Number(parts.day)}-${months[Number(parts.month) - 1]} ${parts.year}` : '—';
}

export function todayISO() {
  const { year, month, day } = dateParts(new Date());
  return `${year}-${month}-${day}`;
}

export function errorMessage(error, fallback = 'Amalni bajarib bo‘lmadi.') {
  return error?.data?.message || error?.message ||
    (error?.status === 'FETCH_ERROR' ? 'Serverga ulanib bo‘lmadi. Internetni tekshiring.' : fallback);
}

export function PageHeader({ actions }) {
  return actions ? <div className="page-header"><div className="page-actions">{actions}</div></div> : null;
}

export function Panel({ title, actions, children, className = '' }) {
  return <section className={`panel ${className}`}>
    {(title || actions) && <header className="panel-header">
      <div>
        {title && <h2>{title}</h2>}
      </div>
      {actions && <div className="panel-actions">{actions}</div>}
    </header>}
    {children}
  </section>;
}

export function Button({ variant = 'primary', children, className = '', type = 'button', ...props }) {
  return <button type={type} className={`btn btn-${variant} ${className}`} {...props}>{children}</button>;
}

const tableActionIcons = { view: Eye, edit: Pencil, receive: Plus, campaign: BadgePercent, archive: Archive, restore: ArchiveRestore,
  payment: CreditCard, history: History, gift: Gift, sale: ShoppingBag, close: X,
  rolls: Layers, return: Undo2, exchange: ArrowLeftRight, document: FileText, fund: ArrowDownLeft, download: ArrowDownToLine, delete: Trash2, print: Printer };

export function TableAction({ action = 'view', label, as: Component = 'button', className = '', ...props }) {
  const Icon = tableActionIcons[action] ?? Eye;
  return <Component {...(Component === 'button' ? { type: 'button' } : Component === 'summary' ? { role: 'button' } : {})}
    className={`table-action ${className}`} title={label} aria-label={label} {...props}>
    <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
  </Component>;
}

export function DataTable({ columns, rows, caption, rowKey, rowClassName, footer, expandedRow }) {
  return <div className="table-wrap"><table className="data-table">
    {caption && <caption className="sr-only">{caption}</caption>}
    <thead><tr>{columns.map(column => <th key={column.key} scope="col" className={column.align === 'end' ? 'align-end' : undefined}>{column.label}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => {
      const key = (rowKey ? rowKey(row) : row._id ?? row.key) ?? index;
      const expanded = expandedRow?.(row, index);
      return <Fragment key={key}>
        <tr className={`${rowClassName?.(row, index) ?? ''}${expanded ? ' data-row-expanded' : ''}`.trim() || undefined}>
          {columns.map(column => <td key={column.key} data-label={column.label} className={column.align === 'end' ? 'align-end' : undefined}>
            {column.render ? column.render(row, index) : row[column.key] || '—'}
          </td>)}
        </tr>
        {expanded && <tr className="data-subrow"><td colSpan={columns.length}>{expanded}</td></tr>}
      </Fragment>;
    })}</tbody>
    {footer && <tfoot><tr>{columns.map(column => <td key={column.key}>{footer[column.key] ?? null}</td>)}</tr></tfoot>}
  </table></div>;
}

export function Badge({ tone = 'neutral', children, className = '' }) {
  return <span className={`badge badge-${tone} ${className}`}>{children}</span>;
}

export function Field({ label, children, hint, className = '' }) {
  return <label className={`field ${className}`}>
    {label && <span>{label}</span>}
    {children}
    {hint && <small>{hint}</small>}
  </label>;
}

export function Select({ children, className = '', value, defaultValue, onChange, name, required, ...props }) {
  const [internalValue, setInternalValue] = useState(defaultValue ?? '');
  const options = Children.toArray(children).filter(isValidElement).map((option) => ({
    value: option.props.value ?? '', label: option.props.children, disabled: option.props.disabled,
  }));
  const selected = value ?? (defaultValue === undefined && internalValue === '' && options[0]?.value !== '' ? options[0]?.value : internalValue);
  function select(next) {
    if (value === undefined) setInternalValue(next);
    onChange?.({ target: { value: next, name } });
  }
  return <span className={`select-wrap ${className}`}>
    <AntSelect {...props} filterSort={props.filterSort ?? searchOptionSort} aria-required={required} value={selected} options={options} onChange={select}
      getPopupContainer={(trigger) => trigger.parentElement} />
    {name && <input type="hidden" name={name} value={selected} readOnly />}
  </span>;
}

export function Empty({ title = 'Ma’lumot yo‘q', description }) {
  return <div className="empty">
    <span className="empty-icon"><Inbox size={20} aria-hidden /></span>
    <strong>{title}</strong>
    {description && <p>{description}</p>}
  </div>;
}

export function Feedback({ error, success }) {
  if (error) return <div className="feedback feedback-error" role="alert"><AlertCircle size={18} aria-hidden />{errorMessage(error)}</div>;
  if (success) return <div className="feedback feedback-success" role="status">{success}</div>;
  return null;
}

export function Pending({ loading, error, children, retry }) {
  if (loading) return <div className="pending" role="status"><LoaderCircle size={20} aria-hidden /> Yuklanmoqda…</div>;
  if (error) return <div className="pending-error">
    <Feedback error={error} />
    {retry && <Button variant="secondary" onClick={retry}>Qayta yuklash</Button>}
  </div>;
  return children;
}

export function Dialog({ title, children, onClose, className = '', draftId = '' }) {
  const titleId = useId();
  const node = useRef(null);
  const draft = useModalDraft(title, draftId);
  const close = () => draft.close(onClose);
  useEffect(() => {
    const dialog = node.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);
  return <dialog
    className={`dialog ${className}`}
    ref={node}
    aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => event.target === node.current && close()}
  >
    <div className="dialog-inner" ref={draft.root} onClickCapture={draft.onClickCapture} onChangeCapture={draft.onChangeCapture} onInputCapture={draft.onInputCapture} onSubmitCapture={draft.onSubmitCapture}>
      <header><h2 id={titleId}>{title}</h2><Button variant="icon" aria-label="Yopish" onClick={close}><X size={20} /></Button></header>
      {children}
    </div>
  </dialog>;
}
