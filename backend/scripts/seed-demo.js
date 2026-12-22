import mongoose from 'mongoose';
import { enterShop, findScriptShop } from './shop-context.js';
import { Employee } from '../src/models/management.js';
import { BonusEntry, Campaign, CashEntry, Customer, Expense, Product, Sale, Shift, StockMovement, StockPayment } from '../src/models/commerce.js';
import { hashPassword } from '../src/utils/password.js';
import { connectDatabase } from '../src/utils/database.js';
import { localDate, shiftDay } from '../src/utils/dates.js';
import { fields } from '../src/validations/management.js';

const products = [
  ['samarkand', 'Samarqand Classic', 'Meros', 'Bordo', 2, 3, 1_890_000, 1_170_000],
  ['atlas', 'Atlas Silk', 'Atlas', 'Shampan', 2, 3, 2_450_000, 1_390_000],
  ['kilim', 'Anadolu Kilim', 'Kilim', 'Terrakota', 1.6, 2.3, 980_000, 610_000],
  ['oslo', 'Oslo Soft', 'Minimal', 'Och kulrang', 2, 2.9, 1_390_000, 815_000],
  ['bukhara', 'Buxoro Royal', 'Meros', 'To‘q ko‘k', 2, 3, 2_180_000, 1_310_000],
  ['ivory', 'Ivory Cloud', 'Comfort', 'Qaymoq rang', 1.6, 2.3, 1_150_000, 695_000]
];

const today = localDate();
const when = (day, time) => new Date(`${day}T${time}:00+05:00`);

async function seed(session) {
  if (await Employee.exists({}).session(session) || await Product.exists({}).session(session)) {
    throw new Error('Demo faqat yangi, bo‘sh sag_demo bazasiga yoziladi.');
  }
  const password = process.env.DEMO_PASSWORD || 'SAG-demo-2026!';
  const staff = [
    ['SAG Admin', 'admin', 'admin', 0],
    ['Aziz Karimov', 'aziz', 'seller', 3_200_000],
    ['Madina Rahimova', 'madina', 'seller', 3_100_000],
    ['Jasur Ismoilov', 'jasur', 'warehouse', 2_800_000]
  ];
  fields.parse({ name: staff[0][0], username: staff[0][1], role: staff[0][2], password });
  const hash = await hashPassword(password);
  const [admin, ...team] = await Employee.insertMany(staff.map(([name, username, role, baseSalary]) => ({
    name, username, role, baseSalary, passwordHash: hash
  })), { session });
  const clients = await Customer.insertMany([
    { name: 'Dilnoza Karimova', phone: '+998900000001' },
    { name: 'Akmal Usmonov', phone: '+998900000002' },
    { name: 'Gulnoza Ergasheva', phone: '+998900000003' },
    { name: 'Bekzod Aliyev', phone: '+998900000004' }
  ], { session });
  const catalog = await Product.insertMany(products.map(([, name, , color, width, length, price, cost], index) => ({
    barcode: String(2000 + index), name, color, width, length,
    price, cost, stock: index === 4 ? 9 : index === 5 ? 14 : 22 + index, lowStock: 5,
    unit: 'dona', employeePriceMode: 'fixed', employeePriceValue: price, employeePrice: price, bonusEligible: index % 2 === 0,
  })), { session });
  const [campaign] = await Campaign.create([{
    name: 'Kuzgi tanlov', description: 'Tanlangan gilamlarga 15% chegirma',
    products: [catalog[0]._id, catalog[2]._id, catalog[4]._id], discountPercent: 15,
    kpiPerUnit: 60_000, startAt: when(shiftDay(today, -20), '08:00'),
    endAt: when(shiftDay(today, 6), '23:59')
  }], { session });
  const receipts = await StockMovement.insertMany(catalog.map((product, i) => ({
    product: product._id, type: 'receipt', quantity: product.stock, stockAfter: product.stock,
    unitCost: products[i][7], supplier: 'Demo ta’minotchi', receivedAt: when(shiftDay(today, -16), '09:00'),
    totalCost: product.stock * products[i][7], paidAmount: product.stock * products[i][7],
    actor: admin._id, actorName: admin.name,
    createdAt: when(shiftDay(today, -16), '09:00')
  })), { session });
  await StockPayment.insertMany(receipts.map((receipt) => ({
    receipt: receipt._id, amount: receipt.totalCost, method: 'transfer', actor: admin._id, actorName: admin.name,
    paidAt: receipt.receivedAt, note: 'Demo kirim to‘lovi',
  })), { session });

  let saleNumber = 0;
  for (let ago = 13; ago >= 0; ago -= 1) {
    const day = shiftDay(today, -ago);
    for (const [sellerIndex, seller] of team.slice(0, 2).entries()) {
      const shift = new Shift({ seller: seller._id, sellerName: seller.name, openedAt: when(day, '08:00'), openingCash: 100_000 });
      shift.expectedCash = shift.openingCash;

      const count = [2, 3, 1, 2, 4, 1, 3][(ago * 3 + sellerIndex * 2) % 7];
      for (let index = 0; index < count; index += 1) {
        const productIndex = (ago + sellerIndex * 3 + index) % catalog.length;
        const product = catalog[productIndex];
        if (!product.stock) continue;
        const active = productIndex % 2 === 0;
        const createdAt = ago === 0 ? new Date(Date.now() - (count - index) * 70_000) : when(day, `1${index + 1}:20`);
        const client = index % 2 === 0 ? clients[(ago + index + sellerIndex) % clients.length] : undefined;
        const subtotal = product.price;
        const discount = active ? Math.round(subtotal * campaign.discountPercent / 100) : 0;
        const total = subtotal - discount;
        const debt = client && (ago + sellerIndex + index) % 5 === 0 ? Math.round(total * 0.3) : 0;
        const paid = total - debt;
        const method = ['cash', 'card', 'transfer'][(ago + index * 2 + sellerIndex) % 3];
        const kpi = active ? campaign.kpiPerUnit : 0;
        const costTotal = products[productIndex][7];
        const bonus = 0;
        const [sale] = await Sale.create([{
          number: `SAG-${day.replaceAll('-', '')}-${String(++saleNumber).padStart(4, '0')}`,
          seller: seller._id, sellerName: seller.name, shift: shift._id,
          customer: client?._id, customerName: client?.name, createdAt,
          lines: [{
            product: product._id, name: product.name, unit: product.unit,
            quantity: 1, price: subtotal, subtotal, discount, total, costTotal,
            bonusEarn: bonus, bonusEligible: product.bonusEligible, kpi,
            campaign: active ? campaign._id : undefined, campaignName: active ? campaign.name : undefined
          }],
          payments: [{ method, amount: paid }], subtotal, discount, total, paid, debt,
          dueDate: debt ? when(shiftDay(day, 5), '18:00') : undefined,
          costTotal, kpiTotal: kpi, bonusEarned: bonus
        }], { session });
        shift[method] += paid;
        if (method === 'cash') shift.expectedCash += paid;
        product.stock -= 1;
        await CashEntry.create([{
          shift: shift._id, seller: seller._id, sellerName: seller.name,
          type: 'sale', method, amount: paid, source: sale._id, createdAt
        }], { session });
        await StockMovement.create([{
          product: product._id, type: 'sale', quantity: -1, stockAfter: product.stock,
          unitCost: costTotal, actor: seller._id, actorName: seller.name, source: sale._id, createdAt
        }], { session });
        if (client) {
          client.bonusBalance += bonus;
          await BonusEntry.create([{ customer: client._id, sale: sale._id, actor: seller._id, type: 'earn', amount: bonus, createdAt }], { session });
        }
      }
      if (sellerIndex === 0 && ago % 2 === 0) {
        const amount = 45_000 + (ago % 4) * 35_000;
        const [expense] = await Expense.create([{
          title: 'Do‘kon uchun sarflov materiallari', category: 'Do‘kon', method: 'cash', amount,
          actor: seller._id, seller: seller._id, sellerName: seller.name, shift: shift._id, createdAt: when(day, '08:45')
        }], { session });
        await CashEntry.create([{
          shift: shift._id, seller: seller._id, sellerName: seller.name,
          type: 'expense', method: 'cash', amount: -amount, source: expense._id, createdAt: expense.createdAt
        }], { session });
        shift.cash -= amount;
        shift.expectedCash -= amount;
      }
      if (ago) {
        shift.status = 'closed';
        shift.closedAt = when(day, '19:10');
        shift.countedCash = shift.expectedCash;
        shift.difference = 0;
      }
      await shift.save({ session });
    }
  }
  for (const product of catalog) await product.save({ session });
  for (const client of clients) await client.save({ session });
}

try {
  await connectDatabase();
  enterShop((await findScriptShop())._id);
  if (!/^sag_demo(?:_[a-z0-9]+)?$/.test(mongoose.connection.name)) {
    throw new Error('Demo uchun sag_demo nomli alohida bazadan foydalaning.');
  }
  await mongoose.connection.transaction(seed);
  console.log('Demo yozuvlar yaratildi. Loginlar: admin, aziz, madina, jasur.');
  console.log(process.env.DEMO_PASSWORD ? 'Parol: DEMO_PASSWORD qiymati.' : 'Standart demo paroli: SAG-demo-2026!');
} catch (error) {
  console.error(error.message.startsWith('Demo ') ? error.message : `Demo yaratilmadi: ${error.name} ${error.code ?? ''}`);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
