import { Router } from 'express';
import mongoose from 'mongoose';
import { Reminder } from '../models/reminder.js';
import { HttpError } from '../utils/http.js';

const router = Router();
function details(body, partial = false) {
  const update = {};
  if (!partial || Object.hasOwn(body, 'text')) {
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 2000) throw new HttpError(400, 'Eslatma matni 1–2000 ta belgidan iborat bo‘lsin.');
    update.text = text;
  }
  if (!partial || Object.hasOwn(body, 'dueDate')) {
    const date = body.dueDate || null;
    if (date && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)))) throw new HttpError(400, 'Sana noto‘g‘ri.');
    update.dueDate = date;
  }
  if (!partial || Object.hasOwn(body, 'priority')) {
    if (!['normal', 'important'].includes(body.priority || 'normal')) throw new HttpError(400, 'Muhimlik darajasi noto‘g‘ri.');
    update.priority = body.priority || 'normal';
  }
  return update;
}
router.use('/reminders', (req, _res, next) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Bu bo‘limga ruxsat yo‘q.');
  next();
});
router.get('/reminders', async (req, res) => {
  res.json(await Reminder.find().sort({ done: 1, createdAt: -1 }).populate('owner', 'name').lean());
});
router.post('/reminders', async (req, res) => {
  res.status(201).json(await Reminder.create({ owner: req.user._id, ...details(req.body) }));
});
router.patch('/reminders/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw new HttpError(400, 'Noto‘g‘ri eslatma ID.');
  const update = details(req.body, true);
  if (Object.hasOwn(req.body, 'done')) {
    if (typeof req.body.done !== 'boolean') throw new HttpError(400, 'Holat noto‘g‘ri.');
    update.done = req.body.done;
  }
  if (!Object.keys(update).length) throw new HttpError(400, 'O‘zgarish kiritilmadi.');
  const reminder = await Reminder.findOneAndUpdate({ _id: req.params.id, owner: req.user._id }, update, { new: true, runValidators: true });
  if (!reminder) throw new HttpError(404, 'Eslatma topilmadi.');
  res.json(reminder);
});
router.delete('/reminders/:id', async (req, res) => {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) throw new HttpError(400, 'Noto‘g‘ri eslatma ID.');
  if (!await Reminder.findOneAndDelete({ _id: req.params.id, owner: req.user._id })) throw new HttpError(404, 'Eslatma topilmadi.');
  res.sendStatus(204);
});
export default router;
