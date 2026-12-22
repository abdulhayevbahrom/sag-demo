import mongoose from 'mongoose';
import { config } from '../config.js';
import { Employee, Settings } from '../models/management.js';
import { Shop } from '../models/shop.js';
import { runInShop } from '../utils/tenant.js';
import { hashPassword } from '../utils/password.js';
import { assertShopActive, checkEmployeeAccess, touchShop, issueToken, publicUser } from '../middlewares/auth.js';
import { login as loginSchema, register as registerSchema } from '../validations/management.js';
import { HttpError } from '../utils/http.js';
import { checkPassword } from '../utils/password.js';

export async function login(req, res) {
  const { username, password } = loginSchema.parse(req.body);
  const employee = await Employee.findOne({ username }).setOptions({ allShops: true }).select('+passwordHash +tokenVersion');
  const valid = await checkPassword(password, employee?.passwordHash);
  if (!valid || !employee?.active) throw new HttpError(401, 'Login yoki parol noto‘g‘ri.');
  const trial = await assertShopActive(employee.shop);
  await checkEmployeeAccess(employee);
  await touchShop(employee.shop);
  res.json({ user: publicUser(employee, trial), token: issueToken(employee) });
}

export async function logout(req, res) {
  await Employee.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  req.app.get('io')?.in(`user:${req.user._id}`).disconnectSockets(true);
  res.status(204).end();
}

export function me(req, res) {
  res.json(publicUser(req.user, req.user.trial));
}

// Yangi do‘kon: do‘kon, uning administratori va sozlamalari birga yaratiladi; sinov muddati boshlanadi.
export async function register(req, res) {
  const input = registerSchema.parse(req.body);
  if (await Employee.exists({ username: input.username }).setOptions({ allShops: true })) {
    throw new HttpError(409, 'Bu login band. Boshqa login tanlang.');
  }
  const passwordHash = await hashPassword(input.password);
  const trialEndsAt = new Date(Date.now() + config.trialDays * 86_400_000);
  let created;
  try {
    created = await mongoose.connection.transaction(async session => {
      const [shop] = await Shop.create([{ name: input.shopName, phone: input.phone, status: 'trial', trialEndsAt }], { session });
      const employee = await runInShop(shop._id, async () => {
        const [admin] = await Employee.create([{ name: input.name, username: input.username, role: 'admin', passwordHash }], { session });
        await Settings.create([{ shopName: input.shopName, shopPhone: input.phone }], { session });
        return admin;
      });
      return { shop, employee };
    });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'Bu login band. Boshqa login tanlang.');
    throw error;
  }
  const { shop, employee } = created;
  res.status(201).json({ user: publicUser(employee, { endsAt: shop.trialEndsAt, expired: false }), token: issueToken(employee) });
}
