import { useState } from 'react';
import { rankSearchResults } from '../search-ranking.jsx';
import { ConfigProvider, Popconfirm, Segmented } from 'antd';
import { Plus } from 'lucide-react';
import { FormattedNumberInput, FormInput } from '../form-controls.jsx';
import { useAuth } from '../auth.js';
import { Button, Field, number, PageHeader, Panel, Pending } from '../ui.jsx';
import { areaLabel, qty, SearchBox, Modal, Notice, useRequest } from './commerceShared.jsx';
import { usePriceCatalogQuery, useCreatePriceCatalogItemMutation, useUpdatePriceCatalogItemMutation, useDeletePriceCatalogItemMutation } from './priceCatalogApi.js';

export function PriceItemForm({ item, onClose, onSaved }) {
  const [name, setName] = useState(item?.name ?? '');
  const [squareMeterPrice, setSquareMeterPrice] = useState(item?.squareMeterPrice ?? null);
  const [meterPrice, setMeterPrice] = useState(item?.meterPrice ?? null);
  const [promotionSquareMeterPrice, setPromotionSquareMeterPrice] = useState(item?.promotionSquareMeterPrice ?? null);
  const [create] = useCreatePriceCatalogItemMutation();
  const [update] = useUpdatePriceCatalogItemMutation();
  const request = useRequest();
  function submit(event) {
    event.preventDefault();
    const body = { name: name.trim(), squareMeterPrice, meterPrice, promotionSquareMeterPrice };
    request.run(item ? update : create, item ? { id: item._id, body } : body, { onSuccess: data => (onSaved ?? onClose)(data) });
  }
  return <Modal title={item ? 'Kategoriyani tahrirlash' : 'Yangi kategoriya'} draftId={item?._id} onClose={onClose} busy={request.busy} className="price-modal"><ConfigProvider componentSize="small">
    <form className="commerce-form commerce-stack price-form" onSubmit={submit}>
      <Field label="Kategoriya nomi"><FormInput value={name} onChange={event => setName(event.target.value)} maxLength={120} required autoFocus /></Field>
      <Field label="1 m² narxi (so‘m)"><FormattedNumberInput value={squareMeterPrice} onChange={setSquareMeterPrice} min={0} max={1e9} precision={0} required /></Field>
      <Field label="1 m narxi (so‘m)"><FormattedNumberInput value={meterPrice} onChange={setMeterPrice} min={0} max={1e9} precision={0} /></Field>
      <Field label="Aksiya narxi · 1 m² (so‘m)"><FormattedNumberInput value={promotionSquareMeterPrice} onChange={setPromotionSquareMeterPrice} min={0} max={1e9} precision={0} /></Field>
      <Notice>{request.error}</Notice>
      <div className="commerce-form-actions"><Button className="btn-sm" variant="secondary" onClick={onClose}>Bekor qilish</Button><Button className="btn-sm" type="submit" disabled={request.busy}>Saqlash</Button></div>
    </form>
  </ConfigProvider></Modal>;
}

export function PricesPage() {
  const { user } = useAuth();
  const admin = user.role === 'admin';
  const query = usePriceCatalogQuery();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [remove] = useDeletePriceCatalogItemMutation();
  const deleteRequest = useRequest();
  const items = rankSearchResults((query.data ?? []).filter(item => item.name.toLocaleLowerCase().includes(search.toLocaleLowerCase())), search);
  return <div className="commerce-stack">
    <PageHeader title="Narxlar" description="Mahsulot kategoriyalari va ularning sotuv narxlari." />
    <Panel className="commerce-stack">
      <Notice>{deleteRequest.error}</Notice>
      <div className="price-list-toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Kategoriyani qidiring" />{admin && <Button className="btn-sm" onClick={() => setCreating(true)}><Plus size={16} /> Yangi</Button>}</div>
      <Pending loading={query.isLoading} error={query.error} retry={query.refetch}>
        {items.length ? <div className="price-table-wrap"><table className="price-table"><thead><tr>
          <th scope="col">Kategoriya</th><th scope="col">1 m² narxi</th><th scope="col">1 m narxi</th><th scope="col">Aksiya / m²</th>{admin && <th scope="col">Amal</th>}
        </tr></thead><tbody>{items.map(item => <tr key={item._id}>
          <td><strong>{item.name}</strong></td>
          <td>{item.squareMeterPrice != null ? number(item.squareMeterPrice) : '—'}</td>
          <td>{item.meterPrice != null ? number(item.meterPrice) : '—'}</td>
          <td>{item.promotionSquareMeterPrice != null ? number(item.promotionSquareMeterPrice) : '—'}</td>
          {admin && <td><div className="price-table-actions"><Button className="btn-sm" variant="secondary" onClick={() => setEditing(item)}>Tahrirlash</Button>
            <Popconfirm title="Kategoriyani o‘chirasizmi?" description="Bog‘langan mahsulot bo‘lsa, o‘chirish mumkin emas." okText="O‘chirish" cancelText="Bekor qilish" okButtonProps={{ danger: true }} onConfirm={() => deleteRequest.run(remove, item._id)}>
              <Button className="btn-sm" variant="secondary" disabled={deleteRequest.busy}>O‘chirish</Button>
            </Popconfirm></div></td>}
        </tr>)}</tbody></table></div> : <p>Kategoriya topilmadi.</p>}
      </Pending>
    </Panel>
    {editing && <PriceItemForm item={editing} onClose={() => setEditing(null)} />}
    {creating && <PriceItemForm onClose={() => setCreating(false)} />}
  </div>;
}
