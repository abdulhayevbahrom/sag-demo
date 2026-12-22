// Sinov do‘koni. `enterShop` ni sinov funksiyasining o‘zida (helper ichida emas) chaqiring:
// AsyncLocalStorage.enterWith faqat chaqirilgan asinxron zanjirga ta’sir qiladi.
export async function createTestShop(name = 'Sinov do‘koni', extra = {}) {
  const { Shop } = await import('../../src/models/shop.js');
  return Shop.create({ name, status: 'active', ...extra });
}
