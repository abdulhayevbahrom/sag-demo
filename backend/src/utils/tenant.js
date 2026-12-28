import { AsyncLocalStorage } from 'node:async_hooks';

// Har so‘rov o‘z do‘koni (shop) kontekstida bajariladi. Mongoose plagini (models/tenant-plugin.js)
// shu qiymatni barcha so‘rovlarga avtomatik qo‘shadi, shuning uchun do‘konlar ma’lumoti aralashmaydi.
const storage = new AsyncLocalStorage();

export function currentShop() {
  return storage.getStore()?.shop;
}

export function runInShop(shop, fn) {
  if (!shop) throw new Error('Do‘kon aniqlanmadi.');
  return storage.run({ shop: String(shop) }, () => {
    const result = fn();
    // Mongoose so‘rovi (Query/Aggregate) `await` qilinganda ishga tushadi, ya’ni kontekstdan tashqarida.
    // Shuning uchun uni shu yerning o‘zida bajaramiz.
    return typeof result?.exec === 'function' ? result.exec() : result;
  });
}

// Skriptlar uchun: joriy asinxron zanjirni shu do‘konga bog‘laydi (await qilinmaydigan, sinxron chaqiruv).
export function enterShop(shop) {
  if (!shop) throw new Error('Do‘kon aniqlanmadi.');
  storage.enterWith({ shop: String(shop) });
}
