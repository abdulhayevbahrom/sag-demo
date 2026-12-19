export function formatNumberInput(value) {
  const text = String(value ?? '').replace(/\s/g, '');
  if (!text) return '';
  const [integer, ...fraction] = text.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return fraction.length ? `${grouped}.${fraction.join('.')}` : grouped;
}

export function parseNumberInput(value) {
  return String(value ?? '').replace(/\s/g, '').replace(',', '.');
}
