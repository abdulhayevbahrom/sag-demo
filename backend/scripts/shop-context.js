import { Shop } from '../src/models/shop.js';

export { enterShop } from '../src/utils/tenant.js';

// Skript qaysi do‘kon ma’lumotlari bilan ishlashini aniqlaydi: SHOP_ID yoki asosiy (primary) do‘kon.
// Chaqiruvchi `enterShop(shop._id)` ni o‘zi (await'siz, yuqori darajada) chaqirishi kerak.
export async function findScriptShop() {
  const shop = process.env.SHOP_ID ? await Shop.findById(process.env.SHOP_ID) : await Shop.findOne({ primary: true });
  if (!shop) throw new Error('Do‘kon topilmadi. Avval "npm run migrate:shops:apply" yoki "npm run seed" ni bajaring yoki SHOP_ID bering.');
  console.log(`Do‘kon: ${shop.name} (${shop._id})`);
  return shop;
}
