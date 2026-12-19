module.exports = {
  apps: [{
    name: 'sag-demo-backend',
    cwd: __dirname,
    script: 'src/server.js',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    max_restarts: 10,
    env: { NODE_ENV: 'production', PRODUCT_IMAGE_DIR: '/root/sag-demo-data/product-images' },
  }],
};
