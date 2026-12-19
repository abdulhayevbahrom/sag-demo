import { ZodError } from 'zod';
import { logger } from '../utils/logger.js';

export function errors(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError) {
    return res.status(422).json({
      message: error.issues[0]?.message || 'Kiritilgan ma’lumotni tekshiring.',
      issues: error.issues.map(({ path, message }) => ({ path, message }))
    });
  }
  if (error.name === 'CastError') return res.status(400).json({ message: 'Identifikator yaroqsiz.' });
  if (error.name === 'ValidationError') return res.status(422).json({ message: 'Kiritilgan ma’lumotni tekshiring.' });
  if (error.code === 11000) return res.status(409).json({ message: error.keyPattern?.barcode ? 'Bu shtrix-kod boshqa mahsulotda mavjud.' : error.keyPattern?.role ? 'Administrator faqat bitta bo‘ladi.' : error.keyPattern?.username ? 'Bu login band. Boshqa login tanlang.' : 'Bu yozuv tizimda allaqachon mavjud.' });
  if (error.name === 'VersionError') return res.status(409).json({ message: 'Yozuv yangilangan. Qayta urinib ko‘ring.' });
  if (error.status === 413) return res.status(413).json({ message: 'Kirimdagi rasmlar hajmi juda katta. Rasmlarni kichraytiring yoki kirimni bir necha qismga bo‘ling.' });
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ message: error.type === 'entity.parse.failed' ? 'JSON formati yaroqsiz.' : error.message });
  }
  if (error.status === 503) return res.status(503).json({ message: error.message });
  logger.error('API xatosi', { error, method: req.method, path: req.originalUrl.split('?')[0], route: req.route?.path, userId: req.user?._id && String(req.user._id) });
  return res.status(500).json({ message: `Serverda xatolik yuz berdi. Qayta urinib ko‘ring.${req.id ? ` (xato raqami: ${req.id.slice(0, 8)})` : ''}` });
}
