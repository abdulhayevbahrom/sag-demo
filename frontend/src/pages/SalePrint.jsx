import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { dateTimeNumeric, number } from "../ui.jsx";
import sagLogo from "../assets/sag-logo.png";
import { prettyUnit, areaLabel } from "./commerceShared.jsx";

const methods = { cash: "Naqd", card: "Karta", transfer: "O‘tkazma" };

export default function SalePrint({ sale, settings, onDone }) {
  const doneRef = useRef(onDone);
  const logoRef = useRef(null);
  doneRef.current = onDone;
  useEffect(() => {
    let cancelled = false;
    const done = () => doneRef.current();
    window.addEventListener("afterprint", done);
    const print = async () => {
      const logo = logoRef.current;
      if (logo && !logo.complete) await new Promise((resolve) => {
        logo.addEventListener('load', resolve, { once: true });
        logo.addEventListener('error', resolve, { once: true });
      });
      if (logo?.naturalWidth && logo.decode) await logo.decode().catch(() => {});
      await document.fonts?.ready;
      if (!cancelled) window.print();
    };
    print();
    return () => {
      cancelled = true;
      window.removeEventListener("afterprint", done);
    };
  }, [sale._id]);

  return createPortal(
    <div className="sale-print-ticket">
      <header>
        <img ref={logoRef} src={sagLogo} alt="SAG logotipi" width="504" height="162" />
        <strong>{settings?.shopName || "SAG Gilam"}</strong>
        {settings?.shopAddress && <span>Manzil: {settings.shopAddress}</span>}
        {settings?.shopPhone && <span>Tel: {settings.shopPhone}</span>}
        <span>To‘lov cheki</span>
      </header>
      <div className="sale-print-meta">
        <div><span>Chek:</span><strong>{sale.number}</strong></div>
        <div><span>Sana:</span><strong>{dateTimeNumeric(sale.createdAt)}</strong></div>
        <div><span>Sotuvchi:</span><strong>{sale.sellerName || "—"}</strong></div>
        {(sale.customer?.name || sale.customerName) && (
          <div><span>Xaridor:</span><strong>{sale.customer?.name ?? sale.customerName}</strong></div>
        )}
        {sale.debtParty === "organization" && (
          <div><span>Tashkilot:</span><strong>{sale.organization?.name ?? sale.organizationName}</strong></div>
        )}
      </div>
      <table>
        <thead>
          <tr>
            <th>Mahsulot</th>
            <th>Miqdor</th>
            <th>Summa</th>
          </tr>
        </thead>
        <tbody>
          {(sale.lines ?? []).map((line, index) => (
            <tr key={line._id ?? index}>
              <td>
                {[line.product?.category?.name, line.product?.name ?? line.name].filter(Boolean).join(', ')}
                <small>
                  {number(line.price)} × {number(Number(line.areaQuantity) > 0 ? line.areaQuantity : line.quantity)}
                </small>
              </td>
              <td>
                {Number(line.areaQuantity) > 0 ? `${number(line.areaQuantity)} m²` : `${number(line.quantity)} ${prettyUnit(line.unit)}`}
                {!(Number(line.areaQuantity) > 0) && areaLabel({ ...line, width: line.width ?? line.product?.width, length: line.length ?? line.product?.length }, line.quantity) && <small>{areaLabel({ ...line, width: line.width ?? line.product?.width, length: line.length ?? line.product?.length }, line.quantity)}</small>}
              </td>
              <td>{number(line.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sale-print-totals">
        <p>
          <span>Jami</span>
          <strong>{number(sale.total)}</strong>
        </p>
        <p>
          <span>To‘langan</span>
          <strong>{number(sale.paid)}</strong>
        </p>
        {sale.debt > 0 && (
          <p>
            <span>Qarz qoldig‘i</span>
            <strong>{number(sale.debt)}</strong>
          </p>
        )}
        {(sale.payments ?? [])
          .filter((payment) => payment.amount > 0)
          .map((payment, index) => (
            <p key={index}>
              <span>{methods[payment.method] ?? payment.method}</span>
              <span>{number(payment.amount)}</span>
            </p>
          ))}
      </div>
      <footer>Xaridingiz uchun rahmat!</footer>
    </div>,
    document.body,
  );
}
