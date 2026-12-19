import { useRef, useState } from 'react';
import { Image as AntImage, Popconfirm, Upload } from 'antd';
import { CloudUpload, Image as ImageIcon, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiBase } from '../api.js';
import { useAuth } from '../auth.js';
import { prepareProductImage } from '../product-image.js';
import { Button, Field } from '../ui.jsx';
import { FormInput, FormattedNumberInput } from '../form-controls.jsx';
import { DataBlock, FormActions, Modal, Notice, qty, SearchBox, useRequest } from './commerceShared.jsx';
import { useCatalogItemsQuery, useCreateCatalogItemMutation, useUpdateCatalogItemMutation, useDeleteCatalogItemMutation } from './catalogApi.js';

function CatalogForm({ item, onClose }) {
  const [name, setName] = useState(item?.name ?? '');
  const [area, setArea] = useState(item?.area ?? null);
  const [imageData, setImageData] = useState(undefined);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const [imageName, setImageName] = useState('');
  const imageInFlight = useRef(false);
  const [create] = useCreateCatalogItemMutation();
  const [update] = useUpdateCatalogItemMutation();
  const request = useRequest();
  const preview = imageData === null ? '' : imageData ?? (item?.image ? `${apiBase}/${item.image}` : '');
  async function selectImage(file) {
    if (imageInFlight.current) return false;
    imageInFlight.current = true;
    setImageBusy(true);
    setImageError('');
    try { setImageData(await prepareProductImage(file)); setImageName(file.name); }
    catch (error) { setImageError(error.message); }
    finally { imageInFlight.current = false; setImageBusy(false); }
    return false;
  }
  function save(event) {
    event.preventDefault();
    if (imageBusy || !name.trim() || !(area > 0) || (!item && !imageData)) return;
    const body = { name: name.trim(), area, ...(imageData !== undefined ? { imageData } : {}) };
    request.run(item ? update : create, item ? { id: item._id, body } : body, { onSuccess: onClose });
  }
  return <Modal title={item ? 'Katalog yozuvini tahrirlash' : 'Katalogga qo‘shish'} onClose={onClose} busy={request.busy || imageBusy}>
    <form className="commerce-form catalog-form" onSubmit={save}>
      <div className="catalog-image-editor">
        <div className="catalog-form-preview">{preview ? <img src={preview} alt="Katalog rasmi" /> : <><ImageIcon size={30} aria-hidden="true" /><span>Rasm tanlanmagan</span></>}</div>
        <div className="catalog-image-upload"><div className="product-image-upload-heading"><strong>Gilam rasmi</strong>{item && preview && <button type="button" className="product-image-remove" disabled={imageBusy || request.busy} onClick={() => { setImageData(null); setImageName(''); setImageError(''); }}><Trash2 size={14} aria-hidden="true" /> Olib tashlash</button>}</div><Upload.Dragger accept="image/jpeg,image/png,image/webp" multiple={false} maxCount={1} showUploadList={false} beforeUpload={selectImage} disabled={imageBusy || request.busy} aria-label="Katalog rasmini yuklash">
          <div className="catalog-upload-label"><CloudUpload size={26} /><strong>{imageBusy ? 'Rasm tayyorlanmoqda…' : preview ? 'Rasmni almashtirish' : 'Rasm yuklash'}</strong><span>{imageName || 'Bosing yoki rasmni shu yerga tashlang'}</span></div>
        </Upload.Dragger><small>JPG, PNG yoki WebP · 3 MB gacha</small></div>
      </div>
      <Notice>{imageError}</Notice>
      <Field label="Nomi"><FormInput value={name} onChange={event => setName(event.target.value)} maxLength={120} required autoFocus /></Field>
      <Field label="Maydoni (m²)"><FormattedNumberInput value={area} onChange={setArea} min={0.001} max={1000000} step={0.001} precision={3} required /></Field>
      <FormActions request={request} onCancel={onClose} disabled={imageBusy || (!item && !imageData) || !(area > 0)} />
    </form>
  </Modal>;
}

export function CatalogPage() {
  const { user } = useAuth();
  const admin = user?.role === 'admin';
  const query = useCatalogItemsQuery();
  const [remove] = useDeleteCatalogItemMutation();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState('');
  const [error, setError] = useState('');
  const items = (query.data ?? []).filter(item => item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  async function deleteItem(item) {
    setDeleting(item._id);
    setError('');
    try { await remove(item._id).unwrap(); }
    catch (failure) { setError(failure?.data?.message ?? 'Yozuvni o‘chirib bo‘lmadi.'); }
    finally { setDeleting(''); }
  }
  return <section className="commerce-stack catalog-page">
    <div className="catalog-toolbar"><div className="catalog-toolbar-actions"><SearchBox value={search} onChange={setSearch} placeholder="Nom bo‘yicha qidirish" />{admin && <Button className="btn-sm" onClick={() => setAdding(true)}><Plus size={16} /> Qo‘shish</Button>}</div></div>
    <Notice>{error}</Notice>
    <DataBlock query={query} rows={items} empty="Katalogda yozuv yo‘q"><div className="catalog-grid">{items.map(item => <article className="catalog-card" key={item._id}>
      <div className="catalog-card-image">{item.image ? <><div className="catalog-card-image-backdrop" style={{ backgroundImage: `url(${JSON.stringify(`${apiBase}/${item.image}`)})` }} aria-hidden="true" /><AntImage src={`${apiBase}/${item.image}`} alt={`${item.name} rasmi`} preview={{ mask: 'Ko‘rish' }} /></> : <div className="catalog-card-image-empty"><ImageIcon size={30} aria-hidden="true" /><span>Rasm yo‘q</span></div>}</div>
      <div className="catalog-card-info"><strong>{item.name}</strong><span>{qty(item.area)} m²</span></div>
      {admin && <div className="catalog-card-actions"><Button variant="secondary" aria-label={`${item.name}ni tahrirlash`} onClick={() => setEditing(item)}><Pencil size={16} /></Button><Popconfirm title="Katalogdan o‘chirish" description={`${item.name} o‘chirilsinmi?`} okText="O‘chirish" cancelText="Bekor qilish" onConfirm={() => deleteItem(item)}><Button variant="secondary" aria-label={`${item.name}ni o‘chirish`} disabled={deleting === item._id}><Trash2 size={16} /></Button></Popconfirm></div>}
    </article>)}</div></DataBlock>
    {(adding || editing) && <CatalogForm item={editing} onClose={() => { setAdding(false); setEditing(null); }} />}
  </section>;
}
