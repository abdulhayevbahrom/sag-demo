export const sectionsByRole = {
  admin: ['/', '/eslatmalar', '/sotuv/yangi', '/sotuv', '/mijozlar', '/qarzdorlar', '/bron', '/mahsulotlar', '/kirimlar', '/yetkazib-beruvchilar', '/aksiyalar', '/narxlar', '/narx-kalkulyatori', '/ta-minot-tolovlari', '/xarajatlar', '/hisobotlar', '/oylik', '/davomat', '/xodimlar', '/amallar', '/sozlamalar'],
  seller: ['/', '/sotuv/yangi', '/sotuv', '/mijozlar', '/qarzdorlar', '/bron', '/mahsulotlar', '/aksiyalar', '/narxlar', '/narx-kalkulyatori', '/xarajatlar', '/hisobotlar'],
  warehouse: ['/', '/mahsulotlar', '/aksiyalar']
};
export const allSections = sectionsByRole.admin;

export function effectiveSections(employee) {
  const defaults = sectionsByRole[employee.role] || [];
  return Array.isArray(employee.sections) ? employee.sections.filter(section => allSections.includes(section)) : defaults;
}

export function validSections(role, sections) {
  return Boolean(sectionsByRole[role]) && Array.isArray(sections) && sections.every(section => allSections.includes(section));
}
