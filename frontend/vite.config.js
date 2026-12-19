import { createLogger, defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.SAG_API_TARGET || 'http://127.0.0.1:4000';
  // Backend qayta ishga tushayotgan paytda (ECONNREFUSED) Vite konsolni proxy xatolari bilan to'ldirmasin.
  // Vite o'zining 'error' tinglovchisini configure()dan keyin qo'shadi, shuning uchun xabarlarni logger darajasida filtrlaymiz.
  const logger = createLogger();
  const quiet = message => /(?:http|ws) proxy error/.test(message) && /ECONNREFUSED|ECONNRESET|socket hang up/.test(message);
  for (const level of ['error', 'warn']) {
    const original = logger[level];
    logger[level] = (message, options) => { if (!quiet(String(message))) original(message, options); };
  }
  const configure = proxy => {
    proxy.on('error', (error, _req, res) => {
      if (res?.writeHead && !res.headersSent) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Server ishga tushmoqda. Bir necha soniyadan keyin qayta urinib ko‘ring.' }));
      }
    });
  };
  const proxy = {
    '/api': { target, changeOrigin: true, configure },
    '/socket.io': { target, changeOrigin: true, ws: true, configure },
  };
  return {
    customLogger: logger,
    oxc: { jsx: { runtime: 'automatic' } },
    server: { host: '0.0.0.0', proxy },
    preview: { proxy },
  };
});
