export const sectionGroups = [
  { label: 'Asosiy', items: [['/', 'Boshqaruv paneli', ['admin', 'seller', 'warehouse']], ['/eslatmalar', 'Eslatmalar', ['admin']]] },
  { label: 'Savdo', items: [['/sotuv/yangi', 'Yangi sotuv'], ['/sotuv', 'Savdo tarixi'], ['/mijozlar', 'Mijozlar'], ['/qarzdorlar', 'Qarzdorlar'], ['/bron', 'Bronlar']] },
  { label: 'Mahsulotlar va aksiyalar', items: [['/mahsulotlar', 'Mahsulotlar', ['admin', 'seller', 'warehouse']], ['/kirimlar', 'Ombor', ['admin']], ['/yetkazib-beruvchilar', 'Yetkazib beruvchilar', ['admin']], ['/aksiyalar', 'Aksiyalar', ['admin', 'seller', 'warehouse']]] },
  { label: 'Narxlar katalogi', items: [['/narxlar', 'Narxlar'], ['/narx-kalkulyatori', 'Narx kalkulyatori']] },
  { label: 'Moliya', items: [['/ta-minot-tolovlari', 'To‘lovlar', ['admin']], ['/xarajatlar', 'Xarajatlar'], ['/hisobotlar', 'Hisobotlar'], ['/oylik', 'Oylik va bonuslar', ['admin']]] },
  { label: 'Boshqaruv', items: [['/xodimlar', 'Xodimlar', ['admin']], ['/davomat', 'Davomat', ['admin']], ['/amallar', 'Amallar tarixi', ['admin']], ['/sozlamalar', 'Sozlamalar', ['admin']]] },
];

export const sectionsForRole = role => sectionGroups.flatMap(group => group.items)
  .filter(([, , roles = ['admin', 'seller']]) => roles.includes(role)).map(([path]) => path);
