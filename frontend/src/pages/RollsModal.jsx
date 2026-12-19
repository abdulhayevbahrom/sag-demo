import { useState } from 'react';
import { Badge, Button, dateTime } from '../ui.jsx';
import { useProductRollsQuery, useRollMovementsQuery } from './commerceApi.js';
import { DataBlock, Modal, qty } from './commerceShared.jsx';
import RollLabelPrint from './RollLabelPrint.jsx';

const stateBadge = { active: ['Faol', 'success'], remnant: ['Kam qoldiq', 'warning'], empty: ['Tugagan', 'neutral'] };
const movementNames = {
  receipt: 'Kirim', sale: 'Sotuv', return: 'Qaytgan', count: 'Sanoq tuzatishi',
  promotion_out: 'Aksiyaga o‘tkazildi', promotion_in: 'Aksiyadan qabul qilindi',
};
// Mahsulotlar jadvali ichida ochiladi, shuning uchun tashqi jadval qoidalari ta'sir qilmasligi uchun div asosidagi panjara.
function RollGrid({ columns, rows, rowKey, rowClassName }) {
  const template = columns.map((column) => column.width ?? 'minmax(0, 1fr)').join(' ');
  return <div className="roll-grid" role="table" style={{ '--roll-columns': template }}>
    <div className="roll-grid-row roll-grid-head" role="row">{columns.map((column) => <div role="columnheader" key={column.key} className={column.align === 'end' ? 'is-end' : undefined}>{column.label}</div>)}</div>
    {rows.map((row, index) => <div role="row" key={rowKey ? rowKey(row) : row._id ?? index} className={`roll-grid-row ${rowClassName?.(row, index) ?? ''}`}>
      {columns.map((column) => <div role="cell" key={column.key} data-label={column.label} className={column.align === 'end' ? 'is-end' : undefined}>{column.render(row, index)}</div>)}
    </div>)}
  </div>;
}

const signed = (value) => `${value > 0 ? '+' : ''}${qty(value)}`;

function RollHistory({ productId, roll, unit }) {
  const query = useRollMovementsQuery({ id: productId, roll: roll._id });
  const rows = query.data ?? [];
  return <section className="roll-history" aria-label={`${roll.label} tarixi`}>
    <DataBlock query={query} rows={rows} empty="Bu rulon bo‘yicha harakat yo‘q">
      <RollGrid rows={rows} columns={[
        { key: 'createdAt', label: 'Vaqt', render: (item) => dateTime(item.createdAt) },
        { key: 'type', label: 'Amal', render: (item) => item.cancelledAt ? 'Bekor qilingan kirim' : movementNames[item.type] ?? item.type },
        { key: 'quantity', label: `Miqdor (${unit})`, align: 'end', render: (item) => <strong className={item.quantity < 0 ? 'roll-minus' : 'roll-plus'}>{signed(item.quantity)}</strong> },
        { key: 'stockAfter', label: 'Mahsulot qoldig‘i', align: 'end', render: (item) => qty(item.stockAfter) },
        { key: 'actorName', label: 'Xodim', render: (item) => item.actorName || '—' },
      ]} />
    </DataBlock>
  </section>;
}

// Mahsulot qatori ostida ochiladigan rulonlar jadvali (sub-table).
export function RollsPanel({ product }) {
  const query = useProductRollsQuery(product._id);
  const [showEmpty, setShowEmpty] = useState(false);
  const [selected, setSelected] = useState(null);
  const [labels, setLabels] = useState(null);
  const cotton = product.unit === 'kg';
  const unit = cotton ? 'kg' : 'm';
  const rolls = query.data?.rolls ?? [];
  const shown = showEmpty ? rolls : rolls.filter((roll) => roll.state !== 'empty');
  const live = rolls.filter((roll) => roll.state !== 'empty');
  const hasCost = rolls.some((roll) => roll.cost != null);
  const chosen = rolls.find((roll) => roll._id === selected);
  const noun = cotton ? 'to‘y' : 'rulon';

  return <div className="commerce-stack roll-modal roll-subtable" aria-label={`${product.name}: ${noun}lar bo‘yicha qoldiq`}>
      {rolls.length > live.length && <div className="roll-summary roll-summary--toggle">
        <Button variant="secondary" onClick={() => setShowEmpty((value) => !value)}>
          {showEmpty ? 'Tugaganlarni yashirish' : `Tugaganlarni ko‘rsatish (${rolls.length - live.length})`}
        </Button>
      </div>}
      <DataBlock query={query} rows={shown} empty={`${noun[0].toUpperCase()}${noun.slice(1)} topilmadi`}>
        <RollGrid rows={shown} rowKey={(roll) => roll._id} rowClassName={(roll) => `${roll.state === 'empty' ? 'roll-row-empty' : ''}`} columns={[
          { key: 'label', width: 'minmax(150px, 1.6fr)', label: noun[0].toUpperCase() + noun.slice(1), render: (roll) => <div className="roll-name">
            <strong>{roll.label}</strong>
            <Badge tone={stateBadge[roll.state][1]}>{stateBadge[roll.state][0]}</Badge>
            {roll.mismatch && <span className="roll-warning" title="Harakat jurnali qoldiqqa mos kelmayapti: tarix to‘liq emas yoki qoldiq qo‘lda o‘zgartirilgan.">Jurnal mos emas</span>}
          </div> },
          { key: 'stock', label: `Qoldiq (${unit})`, align: 'end', render: (roll) => <div className="roll-stock">
            <strong>{qty(roll.stock)}</strong>
            {roll.received > 0 && <span className="roll-bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, roll.stock / roll.received * 100))}%` }} /></span>}
          </div> },
          { key: 'received', label: 'Kirim', align: 'end', render: (roll) => roll.received ? qty(roll.received) : '—' },
          { key: 'reserved', label: 'Band', align: 'end', render: (roll) => roll.reserved ? qty(roll.reserved) : '—' },
          { key: 'receivedAt', width: 'minmax(140px, 1.2fr)', label: 'Kirim sanasi', render: (roll) => roll.receivedAt ? dateTime(roll.receivedAt) : '—' },
          ...(hasCost ? [{ key: 'cost', label: `1 ${unit} tannarxi`, align: 'end', render: (roll) => roll.cost != null ? qty(Math.round(roll.cost)) : '—' }] : []),
          { key: 'history', width: 'max-content', label: 'Amallar', render: (roll) => <div className="roll-actions"><Button variant="secondary" title="Rulon yorlig‘ini chop etish" onClick={() => setLabels([roll])}>Yorliq</Button><Button variant="secondary" onClick={() => setSelected(roll._id)}>Ko‘rish</Button></div> },
        ]} />
      </DataBlock>
      {chosen && <Modal title={`${product.name} · ${chosen.label} tarixi`} wide onClose={() => setSelected(null)}><RollHistory productId={product._id} roll={chosen} unit={unit} /></Modal>}
      {labels && <RollLabelPrint product={product} rolls={labels} onDone={() => setLabels(null)} />}
  </div>;
}
