import { useState } from 'react';
import { SearchSelect as Select } from '../search-ranking.jsx';
import { Calculator } from 'lucide-react';
import { FormattedNumberInput } from '../form-controls.jsx';
import { Field, money, PageHeader, Panel, Pending } from '../ui.jsx';
import { qty } from './commerceShared.jsx';
import { usePriceCatalogQuery } from './priceCatalogApi.js';

export function PriceCalculatorPage() {
  const query = usePriceCatalogQuery();
  const [selectedId, setSelectedId] = useState(null);
  const [width, setWidth] = useState(null);
  const [length, setLength] = useState(null);
  const [quantity, setQuantity] = useState(1);
  const carpets = query.data ?? [];
  const selected = carpets.find(item => item._id === selectedId);
  const squareMeterPrice = selected?.squareMeterPrice > 0 ? selected.squareMeterPrice
    : selected?.unit === 'metr' && selected.width > 0 && selected.meterPrice > 0 ? selected.meterPrice / selected.width : null;
  const area = Number(width) > 0 && Number(length) > 0 ? Number(width) * Number(length) : null;
  const count = selected?.unit === 'metr' ? 1 : quantity;
  const totalArea = area != null && Number.isInteger(count) && count > 0 ? area * count : null;
  const unitPrice = squareMeterPrice != null && area != null ? Math.round(area * squareMeterPrice) : null;
  const total = unitPrice != null && Number.isInteger(count) && count > 0 ? unitPrice * count : null;

  function chooseCarpet(id) {
    setSelectedId(id);
    const carpet = carpets.find(item => item._id === id);
    setWidth(carpet?.width ?? null);
    setLength(carpet?.length ?? null);
  }

  return <div className="commerce-stack price-calculator-page">
    <PageHeader title="Narx kalkulyatori" description="Gilam narxini o‘lcham va miqdor bo‘yicha hisoblang." />
    <Panel className="price-calculator-panel">
      <Pending loading={query.isLoading} error={query.error} retry={query.refetch}>
        <div className="price-calculator-form">
          <Field label="Kategoriya"><Select showSearch optionFilterProp="label" value={selectedId} onChange={chooseCarpet} placeholder="Kategoriyani tanlang" notFoundContent="Kategoriya topilmadi" options={carpets.map(item => ({ value: item._id, label: item.name }))} /></Field>
          <div className="price-calculator-dimensions"><Field label="Eni (m)"><FormattedNumberInput value={width} onChange={setWidth} min={0.001} max={10000} precision={3} placeholder="Eni" /></Field><span aria-hidden="true">×</span><Field label="Bo‘yi (m)"><FormattedNumberInput value={length} onChange={setLength} min={0.001} max={10000} precision={3} placeholder="Bo‘yi" /></Field></div>
          {selected?.unit !== 'metr' && <Field label="Soni (dona)" className="price-calculator-quantity"><FormattedNumberInput value={quantity} onChange={setQuantity} min={1} max={1000000} precision={0} placeholder="Soni" /></Field>}
        </div>
        {selected ? <div className="price-calculator-results" aria-live="polite">
          <div><span>1 m² narxi</span><strong>{squareMeterPrice != null ? money(squareMeterPrice) : 'Narx kiritilmagan'}</strong></div>
          {selected.unit !== 'metr' && <><div><span>1 dona maydoni</span><strong>{area != null ? `${qty(area)} m²` : '—'}</strong></div><div><span>1 dona narxi</span><strong>{unitPrice != null ? money(unitPrice) : '—'}</strong></div></>}
          <div><span>Jami maydon</span><strong>{totalArea != null ? `${qty(totalArea)} m²` : '—'}</strong></div>
          <div className="price-calculator-total"><Calculator size={18} aria-hidden="true" /><span>Jami summa</span><strong>{total != null ? money(total) : '—'}</strong></div>
        </div> : <p className="price-calculator-empty">{carpets.length ? 'Hisoblash uchun gilam tanlang.' : 'Narxlar bo‘limida gilam yo‘q. Avval Narxlar bo‘limiga gilam narxini qo‘shing.'}</p>}
      </Pending>
    </Panel>
  </div>;
}
