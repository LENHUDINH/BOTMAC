const CACHE_NAME = 'bot-farm-shell-v68';
const APP_SHELL = [
  '/style.css', '/ui-system.css', '/app.js', '/manifest.webmanifest', '/icon-192.png',
  '/icon-512.png', '/assets/icons/all.png', '/assets/icons/apple.png', '/assets/icons/bolt.png',
  '/assets/icons/book.png', '/assets/icons/bot.png', '/assets/icons/chat.png', '/assets/icons/check.png',
  '/assets/icons/chest.png', '/assets/icons/clear.png', '/assets/icons/close.png', '/assets/icons/crown.png',
  '/assets/icons/download.png', '/assets/icons/expand.png', '/assets/icons/eye-off.png', '/assets/icons/eye.png',
  '/assets/icons/farm.png', '/assets/icons/food.png', '/assets/icons/gamepad.png', '/assets/icons/gear.png',
  '/assets/icons/globe.png', '/assets/icons/heart.png', '/assets/icons/home.png', '/assets/icons/hourglass.png',
  '/assets/icons/info.png', '/assets/icons/key.png', '/assets/icons/logout.png', '/assets/icons/money-bag.svg', '/assets/icons/pickaxe.png',
  '/assets/icons/play.png', '/assets/icons/plus.png', '/assets/icons/restart.png', '/assets/icons/rpg.png',
  '/assets/icons/save.png', '/assets/icons/scroll.png', '/assets/icons/search.png', '/assets/icons/send.png',
  '/assets/icons/shield.png', '/assets/icons/signal.png', '/assets/icons/sit.png', '/assets/icons/stop.png',
  '/assets/icons/sword.png', '/assets/icons/target.png', '/assets/icons/trash.png', '/assets/icons/warning.png',
  '/assets/textures/amethyst.png', '/assets/textures/bedrock.png', '/assets/textures/crafting.png', '/assets/textures/dark_planks.png',
  '/assets/textures/deepslate.png', '/assets/textures/diamond.png', '/assets/textures/dirt.png', '/assets/textures/emerald.png',
  '/assets/textures/gold.png', '/assets/textures/grass.png', '/assets/textures/gravel.png', '/assets/textures/lapis.png',
  '/assets/textures/lava.png', '/assets/textures/mossy.png', '/assets/textures/netherrack.png', '/assets/textures/obsidian.png',
  '/assets/textures/planks.png', '/assets/textures/redstone.png', '/assets/textures/sand.png', '/assets/textures/snow.png',
  '/assets/textures/stone.png', '/assets/textures/water.png',
  '/assets/textures/stone_blue.png', '/assets/textures/stone_gold.png',
  '/assets/textures/stone_ruby.png', '/assets/textures/stone_teal.png',
  '/assets/textures/button-emerald.png', '/assets/textures/button-ruby.png',
  '/assets/textures/button-gold.png', '/assets/textures/button-indigo.png',
  '/assets/textures/button-amethyst.png', '/assets/textures/button-teal.png',
  '/assets/textures/arcane-rpg-tile.svg', '/assets/textures/arcane-rpg-motifs.svg',
  '/assets/donation/support-mb-vietqr.svg',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (APP_SHELL.includes(url.pathname)) {
    event.respondWith(fetch(request).then(response => {
      if (response.ok) caches.open(CACHE_NAME).then(cache => cache.put(request, response.clone()));
      return response;
    }).catch(() => caches.match(request)));
  }
});
