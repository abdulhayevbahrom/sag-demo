#!/usr/bin/env bash
# SAG backend'ni Ubuntu/Debian serverga o'rnatadi: Node 22, PM2, Nginx, HTTPS.
# Ishlatish (serverda, root sifatida):
#   bash deploy/setup-server.sh api.example.uz https://frontend-psi-topaz-62.vercel.app
# Skript qayta ishga tushirilsa ham xavfsiz (mavjud .env ga tegmaydi).
set -euo pipefail

DOMAIN="${1:?Backend subdomeni kerak. Masalan: api.example.uz}"
FRONTEND_ORIGIN="${2:?Frontend manzili kerak. Masalan: https://frontend-psi-topaz-62.vercel.app}"
REPO="${REPO:-https://github.com/abdulhayevbahrom/sag-demo.git}"
APP_DIR="${APP_DIR:-/root/sag-demo}"
IMAGE_DIR="${IMAGE_DIR:-/root/sag-demo-data/product-images}"
PORT=4050

[ "$(id -u)" -eq 0 ] || { echo "Root sifatida ishga tushiring."; exit 1; }
getent hosts "$DOMAIN" >/dev/null || echo "Ogohlantirish: $DOMAIN hali DNS'da topilmadi. HTTPS olish uchun A yozuvi tayyor bo'lishi kerak."

echo "==> Paketlar"
apt-get update -y
apt-get install -y git curl nginx certbot python3-certbot-nginx ca-certificates

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  echo "==> Node.js 22"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
command -v pm2 >/dev/null || npm install -g pm2

echo "==> Kod: $APP_DIR"
if [ -d "$APP_DIR/.git" ]; then git -C "$APP_DIR" pull --ff-only; else git clone "$REPO" "$APP_DIR"; fi
cd "$APP_DIR"
npm ci --omit=dev -w backend
mkdir -p "$IMAGE_DIR"

if [ ! -f backend/.env ]; then
  echo "==> backend/.env yaratilmoqda"
  read -r -p "MongoDB Atlas ulanish manzili (MONGODB_URI, bazaga nom bilan): " MONGODB_URI
  JWT_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))")"
  umask 077
  cat > backend/.env <<ENV
PORT=$PORT
HOST=127.0.0.1
MONGODB_URI=$MONGODB_URI
JWT_SECRET=$JWT_SECRET
TRUST_PROXY_HOPS=1
FRONTEND_ORIGIN=$FRONTEND_ORIGIN
ENV
else
  echo "==> backend/.env mavjud, o'zgartirilmadi (FRONTEND_ORIGIN ni qo'lda tekshiring)"
fi

echo "==> PM2"
cd "$APP_DIR/backend"
pm2 startOrReload ecosystem.config.cjs --update-env
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null || true

echo "==> Nginx: $DOMAIN"
cat > "/etc/nginx/sites-available/sag-demo" <<NGINX
server {
  listen 80;
  server_name $DOMAIN;
  client_max_body_size 32m;
  location / {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 120s;
  }
}
NGINX
ln -sf /etc/nginx/sites-available/sag-demo /etc/nginx/sites-enabled/sag-demo
nginx -t && systemctl reload nginx

echo "==> HTTPS (Let's Encrypt)"
certbot --nginx -d "$DOMAIN" --redirect

echo
echo "Tayyor: https://$DOMAIN/api/health  (backend ishlayaptimi, tekshiring)"
echo "Admin yaratish:  cd $APP_DIR && npm run seed"
echo "Vercel'ga qo'shing: VITE_API_URL=https://$DOMAIN/api  va  VITE_SOCKET_URL=https://$DOMAIN"
