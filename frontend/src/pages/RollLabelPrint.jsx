import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { qty } from './commerceShared.jsx';

// Rulonga yopishtiriladigan yorliq: katta nom (R-007), mahsulot, o‘lcham va kirim sanasi.
export default function RollLabelPrint({ product, rolls, onDone }) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => {
    const done = () => doneRef.current();
    window.addEventListener('afterprint', done);
    const timer = setTimeout(() => window.print(), 50);
    return () => { clearTimeout(timer); window.removeEventListener('afterprint', done); };
  }, []);
  const cotton = product.unit === 'kg';
  return createPortal(<div className="sale-print-ticket roll-label-sheet">
    {rolls.map((roll) => <section className="roll-label" key={roll._id}>
      <strong className="roll-label-code">{roll.label}</strong>
      <span className="roll-label-name">{product.name}</span>
      {product.color && <span>Rangi: {product.color}</span>}
      {!cotton && product.width ? <span>Eni: {qty(product.width)} m</span> : null}
    </section>)}
  </div>, document.body);
}
