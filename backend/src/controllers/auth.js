import { Employee } from '../models/management.js';
import { assertShopActive, checkEmployeeAccess, issueToken, publicUser } from '../middlewares/auth.js';
import { login as loginSchema } from '../validations/management.js';
import { HttpError } from '../utils/http.js';
import { checkPassword } from '../utils/password.js';

export async function login(req, res) {
  const { username, password } = loginSchema.parse(req.body);
  const employee = await Employee.findOne({ username }).setOptions({ allShops: true }).select('+passwordHash +tokenVersion');
  const valid = await checkPassword(password, employee?.passwordHash);
  if (!valid || !employee?.active) throw new HttpError(401, 'Login yoki parol noto‘g‘ri.');
  await assertShopActive(employee.shop);
  await checkEmployeeAccess(employee);
  res.json({ user: publicUser(employee), token: issueToken(employee) });
}

export async function logout(req, res) {
  await Employee.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  req.app.get('io')?.in(`user:${req.user._id}`).disconnectSockets(true);
  res.status(204).end();
}

export function me(req, res) {
  res.json(publicUser(req.user));
}
