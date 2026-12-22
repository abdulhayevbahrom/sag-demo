import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { config } from './config.js';
import { login, logout, me, register } from './controllers/auth.js';
import { productImage } from './controllers/product-images.js';
import { validateId } from './validations/commerce.js';
import { auth, authenticate, loginLimit } from './middlewares/auth.js';
import superRouter from './routers/super.js';
import { sectionAccess } from './middlewares/sections.js';
import { errors } from './middlewares/errors.js';
import { requestContext } from './utils/logger.js';
import management from './routers/management.js';
import commerce from './routers/commerce.js';
import procurement from './routers/procurement.js';
import priceCatalog from './routers/price-catalog.js';
import catalog from './routers/catalog.js';
import reminders from './routers/reminders.js';

export function createApp() {
  const app = express();
  const server = createServer(app);
  const io = new Server(server, {
    serveClient: false, maxHttpBufferSize: 4096,
    ...(config.frontendOrigins.length ? { cors: { origin: config.frontendOrigins } } : {})
  });
  app.set('io', io);
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');
  app.use(requestContext);
  app.use(helmet({
    strictTransportSecurity: process.env.NODE_ENV === 'production' ? undefined : false,
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'https:'],
        'connect-src': ["'self'"],
        'upgrade-insecure-requests': process.env.NODE_ENV === 'production' ? [] : null
      }
    }
  }));
  if (config.frontendOrigins.length) app.use('/api', (req, res, next) => {
    const origin = req.get('origin');
    if (!origin || !config.frontendOrigins.includes(origin)) return next();
    res.set('Access-Control-Allow-Origin', origin);
    res.vary('Origin');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.set('Access-Control-Allow-Headers', 'Authorization,Content-Type,Idempotency-Key');
      return res.sendStatus(204);
    }
    next();
  });
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.post('/api/procurement/receipts', express.json({ limit: '32mb' }));
  app.use('/api', express.json({ limit: '5mb' }));
  app.get('/api/health', (req, res) => {
    const online = mongoose.connection.readyState === 1;
    res.status(online ? 200 : 503).json({ ok: online });
  });
  app.post('/api/auth/login', loginLimit(), login);
  // Spam do‘konlar yaratilmasligi uchun: bir IP'dan soatiga 5 ta.
  app.post('/api/auth/register', loginLimit({ perIp: 5, perAccount: 5, interval: 60 * 60 * 1000 }), register);
  app.use('/api/super', superRouter);
  app.get('/api/product-images/:id', validateId, productImage);
  app.use('/api', auth);
  app.get('/api/auth/me', me);
  app.post('/api/auth/logout', logout);
  app.use('/api', sectionAccess);
  app.use('/api', management, commerce, procurement, priceCatalog, catalog, reminders);
  app.use('/api', (req, res) => res.status(404).json({ message: 'So‘rov yo‘li topilmadi.' }));

  if (existsSync(path.join(config.frontendDir, 'index.html'))) {
    app.use(express.static(config.frontendDir));
    app.get('/{*path}', (req, res, next) => {
      if (path.extname(req.path)) return next();
      res.sendFile(path.join(config.frontendDir, 'index.html'));
    });
  }
  app.use(errors);

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token;
      if (typeof token !== 'string') throw new Error();
      socket.data.user = await authenticate(token);
      next();
    } catch {
      next(new Error('Tizimga qayta kiring.'));
    }
  });
  io.on('connection', socket => {
    const user = socket.data.user;
    socket.join([`${user.shop}:${user.role}`, `user:${user._id}`]);
    const timeout = setTimeout(() => socket.disconnect(true), Math.max(0, user.expiresAt - Date.now()));
    const accessCheck = user.role === 'admin' ? null : setInterval(() => {
      authenticate(socket.handshake.auth.token).catch(() => socket.disconnect(true));
    }, 30_000);
    socket.once('disconnect', () => { clearTimeout(timeout); if (accessCheck) clearInterval(accessCheck); });
  });

  return { app, server, io };
}
