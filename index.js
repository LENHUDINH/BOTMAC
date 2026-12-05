const mineflayer = require('mineflayer');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');
const { normalizeChestCheckSettings, runChestCheck } = require('./chest-check');
const DEFAULT_SERVER_VERSION = '26.3';
const DEFAULT_CLIENT_VERSION = '1.21.11';
const supportedClientVersions = [...mineflayer.testedVersions].reverse();

function defaultClientVersion(serverConfig) {
  const version = serverConfig?.version || DEFAULT_SERVER_VERSION;
  return version === DEFAULT_SERVER_VERSION ? DEFAULT_CLIENT_VERSION : version;
}

// 1. Cấu hình
const dataDir = process.env.DATA_DIR || __dirname;
fs.mkdirSync(dataDir, { recursive: true });
const configPath = path.join(dataDir, 'config.json');
const secretsPath = path.join(dataDir, 'secrets.json');
let config = {};
let botSecrets = {};

function safeConfigForClient(source = config) {
  const safe = JSON.parse(JSON.stringify(source));
  for (const bot of safe.bots || []) {
    bot.loginConfigured = Boolean(botSecrets[bot.id] || bot.loginCommand);
    delete bot.loginCommand;
  }
  return safe;
}

function persistConfigAndSecrets(nextConfig) {
  const validIds = new Set((nextConfig.bots || []).map(bot => bot.id));
  const nextSecrets = Object.fromEntries(Object.entries(botSecrets).filter(([id]) => validIds.has(id)));
  for (const bot of nextConfig.bots || []) {
    delete bot.loginConfigured;
    if (typeof bot.loginCommand === 'string' && bot.loginCommand.trim()) {
      nextSecrets[bot.id] = bot.loginCommand.trim();
    }
    else if (nextSecrets[bot.id]) bot.loginCommand = nextSecrets[bot.id];
  }

  const diskConfig = JSON.parse(JSON.stringify(nextConfig));
  for (const bot of diskConfig.bots || []) delete bot.loginCommand;
  const tempConfigPath = `${configPath}.tmp`;
  const tempSecretsPath = `${secretsPath}.tmp`;
  fs.writeFileSync(tempSecretsPath, JSON.stringify(nextSecrets, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempSecretsPath, secretsPath);
  fs.chmodSync(secretsPath, 0o600);
  fs.writeFileSync(tempConfigPath, JSON.stringify(diskConfig, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tempConfigPath, configPath);
  fs.chmodSync(configPath, 0o600);
  botSecrets = nextSecrets;
  config = nextConfig;
}

function loadConfig() {
  try {
    const rawData = fs.readFileSync(configPath, 'utf8');
    config = JSON.parse(rawData);
    // Hỗ trợ định dạng cũ nếu có
    if (!config.bots && config.bot) {
      config.bots = [{ id: 'bot_1', enabled: true, ...config.bot }];
      delete config.bot;
    }
    if (fs.existsSync(secretsPath)) {
      botSecrets = JSON.parse(fs.readFileSync(secretsPath, 'utf8'));
    }
    let migrated = false;
    const serverConfig = config.server;
    if (String(serverConfig?.host).trim().toLowerCase() === 'khyxlab.top') {
      if (!serverConfig.version || serverConfig.version === '1.21.8') {
        serverConfig.version = DEFAULT_SERVER_VERSION;
        migrated = true;
      }
    }
    // Extract legacy inline game login commands from config.json.
    for (const bot of config.bots || []) {
      if (bot.loginCommand && !botSecrets[bot.id]) {
        botSecrets[bot.id] = bot.loginCommand;
        migrated = true;
      }
      bot.loginCommand = botSecrets[bot.id] || '';
    }
    if (migrated) persistConfigAndSecrets(config);
    return true;
  } catch (err) {
    console.error('\x1b[31m[LỖI] Không thể đọc file config.json:\x1b[0m', err.message);
    return false;
  }
}

function saveConfig(newConfig) {
  try {
    persistConfigAndSecrets(newConfig);
    return true;
  } catch (err) {
    console.error('\x1b[31m[LỖI] Không thể ghi file config.json:\x1b[0m', err.message);
    return false;
  }
}

loadConfig();

// Bảng màu Terminal
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  dim: '\x1b[2m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  red: '\x1b[31m',
  white: '\x1b[37m'
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const redactCommand = (command) => /^\s*\/login\b/i.test(command) ? '/login [đã ẩn mật khẩu]' : command;

function plainChatComponent(value, depth = 0) {
  if (depth > 12 || value == null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(part => plainChatComponent(part, depth + 1)).join('');
  if (typeof value !== 'object') return '';
  const ownText = typeof value.text === 'string' || typeof value.text === 'number'
    ? String(value.text)
    : (typeof value.fallback === 'string' ? value.fallback : '');
  const args = Array.isArray(value.with) ? value.with.map(part => plainChatComponent(part, depth + 1)).join('') : '';
  const extra = Array.isArray(value.extra) ? value.extra.map(part => plainChatComponent(part, depth + 1)).join('') : '';
  return `${ownText}${args}${extra}`;
}

function collectChatHoverDetails(component, result = [], depth = 0) {
  if (depth > 12 || result.length >= 8 || !component || typeof component !== 'object') return result;
  if (Array.isArray(component)) {
    for (const part of component) collectChatHoverDetails(part, result, depth + 1);
    return result;
  }
  const hover = component.hoverEvent || component.hover_event;
  if (hover && typeof hover === 'object') {
    const action = String(hover.action || 'show_text');
    const value = hover.contents ?? hover.value ?? hover.text ?? '';
    let detail = '';
    if (action === 'show_text') detail = plainChatComponent(value) || String(value || '');
    else if (action === 'show_item' || action === 'show_entity') {
      if (typeof value === 'string') detail = value;
      else {
        try { detail = JSON.stringify(value, null, 2); }
        catch { detail = String(value); }
      }
    }
    detail = String(detail).trim().slice(0, 6000);
    if (detail && !result.some(entry => entry.action === action && entry.text === detail)) {
      result.push({ action, text: detail });
    }
  }
  for (const key of ['with', 'extra']) {
    if (Array.isArray(component[key])) {
      for (const child of component[key]) collectChatHoverDetails(child, result, depth + 1);
    }
  }
  return result;
}

// 2. Web Server & WebSocket
const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

const dashboardPassword = process.env.DASHBOARD_PASSWORD || '';
const sessionSecret = process.env.SESSION_SECRET || (process.env.NODE_ENV === 'production' ? '' : crypto.randomBytes(32).toString('hex'));
if (process.env.NODE_ENV === 'production' && (!dashboardPassword || !sessionSecret)) {
  throw new Error('Thiếu DASHBOARD_PASSWORD hoặc SESSION_SECRET trong môi trường production.');
}

function isLocalDevelopment(req) {
  if (process.env.NODE_ENV === 'production') return false;
  const address = (req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  return address === '127.0.0.1' || address === '::1';
}

function makeSessionCookie(expiresAt) {
  const value = String(expiresAt);
  const signature = crypto.createHmac('sha256', sessionSecret).update(value).digest('base64url');
  return `${value}.${signature}`;
}

function hasValidSession(req) {
  const cookieHeader = req.headers.cookie || '';
  const cookie = cookieHeader.split(';').map(part => part.trim()).find(part => part.startsWith('bot_dashboard_session='));
  if (!cookie) return false;
  const token = decodeURIComponent(cookie.slice('bot_dashboard_session='.length));
  const [expiresText, signature] = token.split('.');
  const expiresAt = Number(expiresText);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() || !signature) return false;
  const expected = crypto.createHmac('sha256', sessionSecret).update(expiresText).digest();
  let supplied;
  try { supplied = Buffer.from(signature, 'base64url'); } catch { return false; }
  return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
}

function safeEqual(a, b) {
  const aBuf = Buffer.from(String(a));
  const bBuf = Buffer.from(String(b));
  return aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
}

const loginAttempts = new Map();
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const allowed = process.env.DASHBOARD_ORIGIN;
  try { return allowed ? origin === allowed : new URL(origin).host === req.headers.host; }
  catch { return false; }
}

app.use(express.json());
app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.get('/login', (req, res) => {
  if (isLocalDevelopment(req)) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});
app.post('/api/login', (req, res) => {
  if (!dashboardPassword) return res.status(503).json({ error: 'Chưa cấu hình mật khẩu dashboard.' });
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Origin không hợp lệ.' });
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const entry = loginAttempts.get(ip) || { count: 0, resetAt: now + 15 * 60 * 1000 };
  if (entry.resetAt <= now) { entry.count = 0; entry.resetAt = now + 15 * 60 * 1000; }
  if (entry.count >= 8) return res.status(429).json({ error: 'Thử đăng nhập quá nhiều. Vui lòng đợi 15 phút.' });
  if (!safeEqual(req.body?.password || '', dashboardPassword)) {
    entry.count += 1;
    loginAttempts.set(ip, entry);
    return res.status(401).json({ error: 'Mật khẩu không đúng.' });
  }
  loginAttempts.delete(ip);
  const secure = process.env.COOKIE_SECURE === 'true' || (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production');
  const expiresAt = now + 7 * 24 * 60 * 60 * 1000;
  res.setHeader('Set-Cookie', `bot_dashboard_session=${encodeURIComponent(makeSessionCookie(expiresAt))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure ? '; Secure' : ''}`);
  res.json({ success: true });
});

app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'bot_dashboard_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ success: true });
});

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  if (req.path === '/login' || req.path === '/api/login' || req.path === '/healthz') return next();
  if (isLocalDevelopment(req)) return next();
  if (hasValidSession(req)) return next();
  if (req.path.startsWith('/api/')) return res.status(401).json({ error: 'Cần đăng nhập.' });
  if (req.path === '/ws') return res.status(401).end();
  return res.redirect('/login');
});

app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  maxAge: '1h',
  setHeaders(res, filePath) {
    // HTML luôn được kiểm tra lại để không bị cache cũ khi cập nhật giao diện.
    if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  }
}));

server.on('upgrade', (req, socket, head) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const localDevelopment = isLocalDevelopment(req);
  if (requestUrl.pathname !== '/ws' || (!localDevelopment && (!hasValidSession(req) || !sameOrigin(req)))) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
});

function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload });
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  });
}

// 3. Lớp quản lý từng Bot (ManagedBot)
class ManagedBot {
  constructor(botConfig, serverConfig) {
    this.config = botConfig;
    this.serverConfig = serverConfig;
    this.id = botConfig.id;
    this.username = botConfig.username;
    this.bot = null;
    this.status = 'offline';
    this.statusLabel = 'Đang Offline';
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.positionMonitor = null;
    this.farmPosition = null;
    this.farmDriftSamples = 0;
    this.nextFarmRecoveryAt = 0;
    this.lastHubRecoveryAt = 0;
    this.lastHubIndicatorAt = 0;
    this.serverLocationHint = 'unknown';
    this.needsServerReselect = false;
    this.pendingRpgSwitchAt = 0;
    this.isStopped = false;
    this.isRunningSequence = false;
    this.isHandlingRespawn = false;
    this.chestCheck = { status: 'idle', message: '' };
    this.chestCheckController = null;
    this.chestFarmHeld = false;
    this.skillCycleTimer = null;
    this.skillCycleIndex = 0;
    this.skillCycleSteps = null;
    this.skillCyclePauseReasons = new Set();
    this.logs = [];
    this.playerKillCounts = new Map();
    this.fullStorageItems = new Set();
    this.storageTransferRetryAfter = new Map();
    this.pendingStorageTransfer = null;
    this.lastServerMessage = '';
    this.lastServerMessageAt = 0;
    this.statsBroadcastTimer = null;
    this.stats = {
      health: 20,
      food: 20,
      coords: 'X: --, Y: --, Z: --',
      ping: 0,
      version: serverConfig.version || DEFAULT_SERVER_VERSION
    };
  }

  log(tag, message, color = colors.white, hexColor = null, metadata = {}) {
    const timestamp = new Date().toLocaleTimeString('vi-VN', { hour12: false });
    const cleanTag = tag.replace(/[\[\]]/g, '');

    // Log to terminal (strip § if terminal doesn't handle §)
    const terminalMsg = message.replace(/§[0-9a-fk-or]/gi, '');
    console.log(`${colors.dim}[${timestamp}]${colors.reset} ${colors.yellow}[${this.username}]${colors.reset} ${color}${tag}${colors.reset} ${terminalMsg}`);

    const logItem = {
      botId: this.id,
      botName: this.username,
      time: timestamp,
      tag: cleanTag,
      text: message, // Preserve Minecraft § and ANSI color codes for web dashboard!
      color: hexColor
    };
    if (Array.isArray(metadata.hoverDetails) && metadata.hoverDetails.length) {
      logItem.hoverDetails = metadata.hoverDetails.slice(0, 8);
    }

    this.logs.push(logItem);
    if (this.logs.length > 300) this.logs.shift();

    broadcast('bot_log', logItem);
  }

  setStatus(status, label) {
    this.status = status;
    this.statusLabel = label;
    broadcast('bot_status', {
      botId: this.id,
      status,
      statusLabel: label
    });
  }

  broadcastStats() {
    if (this.bot) {
      this.stats.health = this.bot.health !== undefined ? this.bot.health : '--';
      this.stats.food = this.bot.food !== undefined ? this.bot.food : '--';
      if (this.bot.entity) {
        const p = this.bot.entity.position;
        this.stats.coords = `X: ${p.x.toFixed(1)}, Y: ${p.y.toFixed(1)}, Z: ${p.z.toFixed(1)}`;
      }
      if (this.bot.player) {
        this.stats.ping = this.bot.player.ping || 0;
      }
    }
    // Batch bursty health/respawn events so the dashboard stays responsive
    // without sending redundant snapshots for the same bot.
    if (this.statsBroadcastTimer) return;
    this.statsBroadcastTimer = setTimeout(() => {
      this.statsBroadcastTimer = null;
      broadcast('bot_stats', {
        botId: this.id,
        stats: this.stats,
        skillCycleOn: Boolean(this.skillCycleSteps),
        skillCyclePaused: this.skillCyclePauseReasons.size > 0
      });
    }, 500);
    this.statsBroadcastTimer.unref?.();
  }

  waitForWindow(timeoutMs = 4000) {
    return new Promise((resolve) => {
      if (!this.bot) return resolve(null);
      if (this.bot.currentWindow) return resolve(this.bot.currentWindow);

      let timer;
      const onWinOpen = (win) => {
        clearTimeout(timer);
        resolve(win);
      };

      timer = setTimeout(() => {
        if (this.bot) this.bot.removeListener('windowOpen', onWinOpen);
        resolve(null);
      }, timeoutMs);

      this.bot.once('windowOpen', onWinOpen);
    });
  }

  async runSequence({ preserveFarmPosition = false } = {}) {
    if (this.chestFarmHeld || this.isRunningSequence || !this.bot) return;
    this.isRunningSequence = true;
    // Chuỗi vào RPG cần quyền điều khiển chat/hotbar; tạm nhường chu kỳ kỹ năng.
    this.pauseSkillCycle();
    const sequenceBot = this.bot;
    this.farmDriftSamples = 0;
    const savedFarmPosition = preserveFarmPosition && this.farmPosition
      ? { ...this.farmPosition }
      : null;

    try {
      this.log('[QUY TRÌNH]', 'Bắt đầu: Join ➔ /login ➔ /server khyxrpg ➔ /home ➔ /sit', colors.cyan, '#06b6d4');

      // 1. Chờ spawn ổn định
      const spawnDelay = this.config.delayAfterSpawnMs || 2000;
      await sleep(spawnDelay);
      if (this.bot !== sequenceBot) return;

      // 2. Gửi lệnh Login
      if (this.config.loginCommand && this.config.loginCommand.trim() !== '') {
        this.log('[BƯỚC 1/4]', 'Gửi lệnh đăng nhập (đã ẩn nội dung bảo mật).', colors.yellow, '#f59e0b');
        this.bot.chat(this.config.loginCommand);
      }

      // 3. Nhận diện vị trí trước; chỉ chuyển cụm khi đã xác nhận đang ở Hub.
      if (this.config.autoSelectRpg !== false) {
        const loginDelay = this.config.delayAfterLoginMs || 2500;
        await sleep(loginDelay);
        if (this.bot !== sequenceBot) return;

        // Gói tài nguyên được tự chấp nhận bởi các listener add_resource_pack /
        // resource_pack_send đã đăng ký khi tạo kết nối Mineflayer.
        this.updateServerLocationHint(this.getScoreboardPresenceText(sequenceBot), true);
        // Chờ scoreboard/tin nhắn máy chủ nhận diện vị trí sau lúc spawn.
        for (let attempt = 0; this.serverLocationHint === 'unknown' && attempt < 8; attempt++) {
          await sleep(1000);
          if (this.bot !== sequenceBot) return;
          this.updateServerLocationHint(this.getScoreboardPresenceText(sequenceBot), true);
        }
        if (this.serverLocationHint !== 'rpg') {
          this.log('[BƯỚC 2/4]', this.serverLocationHint === 'hub'
            ? 'Đã xác nhận bot ở Hub. Gửi /server khyxrpg để vào cụm RPG...'
            : 'Chưa xác nhận bot đã ở RPG. Thử /server khyxrpg để chuyển vào cụm...', colors.yellow, '#f59e0b');
          this.needsServerReselect = true;
          this.pendingRpgSwitchAt = Date.now();
          sequenceBot.chat('/server khyxrpg');
          // Chờ proxy chuyển cụm, chấp nhận gói tài nguyên và nhận diện server.
          await sleep(6500);
          if (this.bot !== sequenceBot) return;
          this.updateServerLocationHint(this.getScoreboardPresenceText(sequenceBot), true);
          this.needsServerReselect = this.serverLocationHint !== 'rpg';
          if (this.needsServerReselect) {
            const retryMs = Math.max(5000, Math.min(Number(config.settings?.positionCheckIntervalMs) || 30000, 300000));
            this.nextFarmRecoveryAt = Date.now() + retryMs;
            this.pauseSkillCycle('hub');
            this.log('[CẢNH BÁO]', `Chưa xác nhận vào RPG; tạm dừng /home và /sit. Sẽ thử /server khyxrpg lại sau ${Math.round(retryMs / 1000)} giây.`, colors.yellow, '#f59e0b');
            return;
          }
        } else {
          this.needsServerReselect = false;
          this.log('[BƯỚC 2/4]', 'Bot đã ở cụm RPG; bỏ qua lệnh chuyển cụm.', colors.cyan, '#06b6d4');
        }
      }

      if (this.bot !== sequenceBot) return;

      // 4. Về điểm farm
      if (this.config.homeCommand && this.config.homeCommand.trim() !== '') {
        this.log('[BƯỚC 3/4]', `Gửi lệnh về farm: ${colors.magenta}${this.config.homeCommand}${colors.reset}`, colors.yellow, '#f59e0b');
        this.bot.chat(this.config.homeCommand);
      }

      // 5. Chờ dịch chuyển xong
      const homeDelay = this.config.delayAfterHomeMs || 3500;
      await sleep(homeDelay);
      if (this.bot !== sequenceBot) return;

      // 6. Ngồi yên & Cầm ô số 5
      if (this.config.sitCommand && this.config.sitCommand.trim() !== '') {
        this.log('[BƯỚC 4/4]', `Gửi lệnh ngồi: ${colors.magenta}${this.config.sitCommand}${colors.reset}`, colors.green, '#10b981');
        this.bot.chat(this.config.sitCommand);

        await sleep(1000);
        try {
          const slotIndex = (this.config.holdHotbarSlot ? this.config.holdHotbarSlot - 1 : 4);
          this.bot.setQuickBarSlot(slotIndex);
          this.log('[HOTBAR]', `Đã chuyển tay cầm sang ô số ${slotIndex + 1} trên hotbar!`, colors.cyan, '#06b6d4');
        } catch {}

        this.log('[HOÀN TẤT]', 'Bot đã ở điểm farm, cầm ô số 5 và ngồi yên treo 24/7!', colors.bright + colors.green, '#10b981');
      }
      if (savedFarmPosition && this.bot?.entity?.position) {
        const p = this.bot.entity.position;
        const distance = Math.hypot(p.x - savedFarmPosition.x, p.y - savedFarmPosition.y, p.z - savedFarmPosition.z);
        const threshold = Math.max(2, Number(config.settings?.farmDriftDistance) || 6);
        this.farmPosition = savedFarmPosition;
        if (distance <= threshold) {
          this.nextFarmRecoveryAt = 0;
          // Đang đứng đúng điểm farm nghĩa là bot đã ở trong cụm RPG: mở lại
          // chu kỳ kỹ năng nếu trước đó bị tạm dừng vì nghi ngờ ở Hub.
          this.resumeSkillCycle('hub');
          this.log('[TỰ PHỤC HỒI]', `Đã quay lại vùng farm (cách tọa độ chuẩn ${distance.toFixed(1)} block).`, colors.green, '#10b981');
        } else {
          this.nextFarmRecoveryAt = Date.now() + 60000;
          this.log('[CẢNH BÁO]', `Chuỗi farm chưa đưa bot về đúng vùng (còn lệch ${distance.toFixed(1)} block); sẽ thử lại sau 60 giây.`, colors.yellow, '#f59e0b');
        }
      } else {
        this.rememberFarmPosition();
        this.nextFarmRecoveryAt = 0;
      }
    } catch (err) {
      this.log('[LỖI TIẾN TRÌNH]', err.message, colors.red, '#ef4444');
    } finally {
      // Keep the last observed server location. The position monitor uses it
      // to retry selection if the proxy left the bot in a hub.
      this.isRunningSequence = false;
      this.resumeSkillCycle();
    }
  }

  async resumeFarmAtHome() {
    if (this.chestFarmHeld || this.isRunningSequence || !this.bot) return;
    this.isRunningSequence = true;
    this.pauseSkillCycle();
    this.farmDriftSamples = 0;
    const activeBot = this.bot;
    try {
      this.log('[TỰ PHỤC HỒI]', 'Bot lệch khỏi vùng farm liên tục; chỉ gửi /home rồi /sit để treo farm lại.', colors.yellow, '#f59e0b');
      if (this.config.homeCommand?.trim()) {
        this.bot.chat(this.config.homeCommand);
        await sleep(this.config.delayAfterHomeMs || 3500);
      }
      if (this.bot !== activeBot) return;
      if (this.config.sitCommand?.trim()) {
        this.bot.chat(this.config.sitCommand);
        await sleep(1000);
      }
      if (this.bot !== activeBot) return;
      try {
        const slotIndex = this.config.holdHotbarSlot ? this.config.holdHotbarSlot - 1 : 4;
        this.bot.setQuickBarSlot(slotIndex);
      } catch {}

      const p = this.bot.entity?.position;
      if (p && this.farmPosition) {
        const distance = Math.hypot(p.x - this.farmPosition.x, p.y - this.farmPosition.y, p.z - this.farmPosition.z);
        const threshold = Math.max(2, Number(config.settings?.farmDriftDistance) || 6);
        if (distance <= threshold) {
          this.nextFarmRecoveryAt = 0;
          this.resumeSkillCycle('hub');
          this.log('[TỰ PHỤC HỒI]', `Đã về lại vùng farm bằng /home và /sit (lệch ${distance.toFixed(1)} block).`, colors.green, '#10b981');
        } else {
          this.nextFarmRecoveryAt = Date.now() + 60000;
          this.log('[CẢNH BÁO]', `Đã gửi /home và /sit nhưng vẫn lệch ${distance.toFixed(1)} block; sẽ kiểm tra lại sau 60 giây.`, colors.yellow, '#f59e0b');
        }
      }
    } catch (err) {
      this.log('[LỖI PHỤC HỒI]', `Không chạy được chuỗi /home, /sit: ${err.message}`, colors.red, '#ef4444');
      this.nextFarmRecoveryAt = Date.now() + 60000;
    } finally {
      this.isRunningSequence = false;
      this.resumeSkillCycle();
    }
  }

  start() {
    if (this.bot) return;
    this.isStopped = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    this.setStatus('connecting', 'Đang kết nối...');
    const clientVersion = this.serverConfig.clientVersion || defaultClientVersion(this.serverConfig);
    this.log('[KẾT NỐI]', `Đang kết nối tới ${this.serverConfig.host}:${this.serverConfig.port || 25565} bằng Minecraft ${clientVersion}...`, colors.blue, '#3b82f6');
    const botOptions = {
      host: this.serverConfig.host,
      port: this.serverConfig.port || 25565,
      username: this.config.username,
      auth: this.config.auth || 'offline',
      version: clientVersion,
      // Giảm số chunk được giữ trong bộ nhớ; có thể ghi đè trong config.
      viewDistance: config.settings?.viewDistance || 'tiny',
      // Enable normal player chat as well as commands. `commandsOnly` hides
      // regular chat from the client and prevents the dashboard chat bar from
      // behaving like a full in-game chat console.
      chat: 'enabled',
      defaultChatPatterns: false
    };

    try {
      this.bot = mineflayer.createBot(botOptions);
    } catch (err) {
      this.log('[LỖI KHỞI TẠO]', err.message, colors.red, '#ef4444');
      this.setStatus('offline', 'Lỗi khởi tạo');
      this.scheduleReconnect();
      return;
    }

    this.bot.once('spawn', () => {
      const activeBot = this.bot;
      this.reconnectAttempts = 0;
      this.needsServerReselect = this.config.autoSelectRpg !== false;
      this.serverLocationHint = 'unknown';
      this.setStatus('online', 'Đang Online');
      this.log('[THÀNH CÔNG]', `Đã xuất hiện trong game! (Phiên bản: ${this.bot.version})`, colors.green, '#10b981');
      this.broadcastStats();
      this.runSequence({ preserveFarmPosition: Boolean(this.farmPosition) });
      this.startPositionMonitor(activeBot);
      // Khôi phục chu kỳ kỹ năng đã lưu riêng cho bot này sau khi kết nối lại
      // (chuỗi sẽ tự chờ tới khi hết lý do tạm dừng rồi mới chạy).
      if (this.config.skillCycleEnabled === true && Array.isArray(this.config.skillSlots) && this.config.skillSlots.length) {
        this.startSkillCycle(this.config.skillSlots);
      }
    });

    // Xử lý gói tài nguyên 3 bước chuẩn 1.21.x: ACCEPTED ➔ DOWNLOADED ➔ LOADED
    this.bot._client.on('add_resource_pack', (data) => {
      this.log('[RESOURCE PACK]', 'Server gửi gói tài nguyên. Đang phản hồi chuỗi hợp lệ...', colors.yellow, '#f59e0b');
      this.bot._client.write('resource_pack_receive', { uuid: data.uuid, result: 3 });
      setTimeout(() => {
        this.bot._client.write('resource_pack_receive', { uuid: data.uuid, result: 4 });
        setTimeout(() => {
          this.log('[RESOURCE PACK]', 'Hoàn tất nạp gói tài nguyên thành công!', colors.green, '#10b981');
          this.bot._client.write('resource_pack_receive', { uuid: data.uuid, result: 0 });
        }, 1200);
      }, 800);
    });

    this.bot._client.on('resource_pack_send', (data) => {
      const packId = data.uuid || data.hash;
      const key = data.uuid ? 'uuid' : 'hash';
      this.bot._client.write('resource_pack_receive', { [key]: packId, result: 3 });
      setTimeout(() => {
        this.bot._client.write('resource_pack_receive', { [key]: packId, result: 4 });
        setTimeout(() => {
          this.bot._client.write('resource_pack_receive', { [key]: packId, result: 0 });
        }, 1200);
      }, 800);
    });

    this.bot.on('message', (jsonMsg, position, sender) => {
      try {
        // Preserve the complete formatted component, including player rank,
        // level and RGB colors. Use plain text only if formatted output is empty.
        const formatted = typeof jsonMsg?.toMotd === 'function' ? jsonMsg.toMotd() : '';
        const plain = typeof jsonMsg?.toString === 'function' ? jsonMsg.toString() : String(jsonMsg);
        const text = String(formatted || plain || '').trim();
        if (!text) return;
        // Ignore normal player chat so another player mentioning "hub" cannot
        // trigger a farm recovery. Still inspect system/action-bar messages.
        if (position !== 'chat' || !sender) this.updateServerLocationHint(text);

        // Suppress only near-simultaneous duplicate packets. Legitimate repeated
        // game messages (for example repeated rewards) remain visible.
        const now = Date.now();
        const signature = `${position || ''}:${text}`;
        if (signature === this.lastServerMessage && now - this.lastServerMessageAt < 100) return;
        this.lastServerMessage = signature;
        this.lastServerMessageAt = now;
        this.log('[SERVER]', text, colors.white, '#cbd5e1', {
          hoverDetails: collectChatHoverDetails(jsonMsg?.json)
        });
        this.handleStorageTransferRejection(text);
        // Parse both Mineflayer's formatted rendering and its plain component
        // text so server color/translation formatting cannot hide the [Kho] line.
        this.handleStorageCapacityMessage(`${formatted}\n${plain}`);
        if (position !== 'chat' || !sender) {
          const killer = this.getPlayerKillerFromDeathMessage(text);
          if (killer) this.recordPlayerKill(killer);
        }
      } catch {
        const text = String(jsonMsg).trim();
        if (text) this.log('[SERVER]', text, colors.white, '#cbd5e1');
      }
    });

    this.bot.on('health', () => {
      this.broadcastStats();
      if (this.bot.health <= 6) {
        this.log('[CẢNH BÁO]', `Máu thấp: ${this.bot.health}/20!`, colors.red, '#ef4444');
      }
    });

    this.bot.on('death', () => this.stopChestCheck('Bot bị hạ gục khi kiểm tra.'));

    this.bot.on('respawn', () => {
      if (this.chestFarmHeld) return;
      this.log('[HỒI SINH]', 'Hồi sinh lại! Đang tự động về farm...', colors.yellow, '#f59e0b');
      this.broadcastStats();
      const respawnedBot = this.bot;
      const savedFarmPosition = this.farmPosition ? { ...this.farmPosition } : null;
      this.isHandlingRespawn = true;
      this.pauseSkillCycle('respawn');
      setTimeout(async () => {
        try {
          if (this.bot !== respawnedBot) return;
          this.updateServerLocationHint(this.getScoreboardPresenceText(respawnedBot), true);
            const respawnPosition = respawnedBot.entity?.position;
            const respawnDrift = savedFarmPosition && respawnPosition
              ? Math.hypot(respawnPosition.x - savedFarmPosition.x, respawnPosition.y - savedFarmPosition.y, respawnPosition.z - savedFarmPosition.z)
              : Infinity;
            const driftThreshold = Math.max(2, Number(config.settings?.farmDriftDistance) || 6);
          if (config.settings?.autoFarmRecovery !== false && this.config.autoFarmRecovery !== false &&
              this.serverLocationHint === 'hub' && (!savedFarmPosition || respawnDrift > driftThreshold)) {
            this.lastHubRecoveryAt = Date.now();
            this.nextFarmRecoveryAt = Date.now() + 15000;
            this.log('[TỰ PHỤC HỒI]', 'Bot vừa hồi sinh/chuyển máy chủ tại Hub; đang vào lại RPG và điểm farm.', colors.yellow, '#f59e0b');
            this.runSequence({ preserveFarmPosition: Boolean(savedFarmPosition) });
            return;
          }
          if (this.config.homeCommand) {
            this.bot.chat(this.config.homeCommand);
            await sleep(this.config.delayAfterHomeMs || 3500);
          }
          if (this.bot === respawnedBot && this.config.sitCommand) {
            this.bot.chat(this.config.sitCommand);
            await sleep(1000);
            try {
              const slotIndex = (this.config.holdHotbarSlot ? this.config.holdHotbarSlot - 1 : 4);
              this.bot.setQuickBarSlot(slotIndex);
            } catch {}
          }
          if (this.bot !== respawnedBot || !this.bot?.entity?.position) return;
          if (savedFarmPosition) {
            const p = this.bot.entity.position;
            const distance = Math.hypot(p.x - savedFarmPosition.x, p.y - savedFarmPosition.y, p.z - savedFarmPosition.z);
            const threshold = Math.max(2, Number(config.settings?.farmDriftDistance) || 6);
            this.farmPosition = savedFarmPosition;
            if (distance > threshold) {
              this.farmDriftSamples = 0;
              this.nextFarmRecoveryAt = Date.now() + 15000;
              this.log('[CẢNH BÁO]', `Sau hồi sinh đã gửi /home và /sit nhưng vẫn cách điểm farm ${distance.toFixed(1)} block; sẽ tiếp tục kiểm tra vị trí.`, colors.yellow, '#f59e0b');
            } else {
              this.farmDriftSamples = 0;
              this.nextFarmRecoveryAt = 0;
              this.resumeSkillCycle('hub');
            }
          } else {
            this.rememberFarmPosition();
            this.nextFarmRecoveryAt = 0;
          }
        } catch (err) {
          this.log('[LỖI PHỤC HỒI]', err.message, colors.red, '#ef4444');
        } finally {
          this.isHandlingRespawn = false;
          this.resumeSkillCycle('respawn');
        }
      }, 2000);
    });

    this.bot.on('kicked', (reason) => {
      this.log('[BỊ KICK]', typeof reason === 'string' ? reason : JSON.stringify(reason), colors.red, '#ef4444');
      this.cleanup();
      this.setStatus('offline', 'Bị Kick');
      this.scheduleReconnect();
    });

    this.bot.on('end', (reason) => {
      this.log('[NGẮT KẾT NỐI]', `Mất kết nối (${reason || 'Không rõ'}).`, colors.yellow, '#f59e0b');
      this.cleanup();
      this.setStatus('offline', 'Đã ngắt kết nối');
      this.scheduleReconnect();
    });

    this.bot.on('error', (err) => {
      this.log('[LỖI MẠNG]', err.message, colors.red, '#ef4444');
      this.cleanup();
      this.setStatus('offline', 'Lỗi mạng');
      this.scheduleReconnect();
    });
  }

  cleanup() {
    this.stopChestCheck('Đã ngắt kết nối Minecraft.');
    this.chestFarmHeld = false;
    if (this.statsBroadcastTimer) {
      clearTimeout(this.statsBroadcastTimer);
      this.statsBroadcastTimer = null;
    }
    if (this.skillCycleTimer) {
      clearTimeout(this.skillCycleTimer);
      this.skillCycleTimer = null;
    }
    this.skillCycleSteps = null;
    if (this.positionMonitor) {
      clearInterval(this.positionMonitor);
      this.positionMonitor = null;
    }
    this.skillCyclePauseReasons.clear();
    if (this.bot) {
      try { this.bot._client?.removeAllListeners(); } catch {}
      this.bot.removeAllListeners();
      this.bot = null;
    }
  }

  stop() {
    this.isStopped = true;
    this.stopChestCheck('Bot đã dừng.');
    this.stopSkillCycle(true);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.bot) {
      this.bot.quit();
      this.cleanup();
    }
    this.setStatus('offline', 'Đã dừng');
    this.log('[ĐIỀU KHIỂN]', 'Bot đã dừng.', colors.yellow, '#f59e0b');
  }

  restart() {
    this.log('[ĐIỀU KHIỂN]', 'Đang khởi động lại Bot...', colors.cyan, '#06b6d4');
    this.stop();
    setTimeout(() => {
      this.start();
    }, 1200);
  }

  scheduleReconnect() {
    // A server restart can keep the connection unavailable for an arbitrary
    // amount of time. Keep retrying until the user explicitly stops this bot;
    // legacy autoReconnect=false settings must not disable recovery.
    if (this.isStopped || this.reconnectTimer) return;
    const baseDelay = Math.max(1000, Number(this.config.reconnectDelayMs || config.settings?.reconnectDelayMs) || 5000);
    const maxDelay = Math.max(baseDelay, Number(config.settings?.maxReconnectDelayMs) || 60000);
    const delay = Math.min(maxDelay, baseDelay * (2 ** Math.min(this.reconnectAttempts, 6)));
    this.reconnectAttempts += 1;
    this.setStatus('reconnecting', `Chờ Reconnect (${(delay / 1000).toFixed(0)}s)`);
    this.log('[RECONNECT]', `Sẽ tự động kết nối lại sau ${(delay / 1000).toFixed(0)} giây...`, colors.cyan, '#06b6d4');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.start();
    }, delay);
  }

  rememberFarmPosition() {
    if (!this.bot?.entity?.position) return;
    const p = this.bot.entity.position;
    this.farmPosition = { x: p.x, y: p.y, z: p.z };
    this.log('[TỌA ĐỘ FARM]', `Đã ghi nhận điểm farm chuẩn: X ${p.x.toFixed(1)}, Y ${p.y.toFixed(1)}, Z ${p.z.toFixed(1)}.`, colors.green, '#10b981');
  }

  getPresenceKeywords(settingName, defaults) {
    const configured = config.settings?.[settingName];
    const values = Array.isArray(configured)
      ? configured
      : typeof configured === 'string'
        ? configured.split(',')
        : defaults;
    return values
      .map(value => String(value).trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase())
      .filter(Boolean);
  }

  updateServerLocationHint(rawText, clearUnknown = false) {
    const text = String(rawText || '')
      .replace(/§[0-9a-fk-or]/gi, '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
      .toLowerCase();
    if (!text) return this.serverLocationHint;

    const rpgKeywords = this.getPresenceKeywords('rpgServerKeywords', ['khyxrpg', 'khyx rpg', 'khyx-rpg']);
    const hubKeywords = this.getPresenceKeywords('hubServerKeywords', ['hub', 'lobby', 'sanh']);
    const confirmedRpgSwitch = Date.now() - this.pendingRpgSwitchAt < 20000 &&
      (/already connected to this server/.test(text) || /da tham gia/.test(text));
    if (rpgKeywords.some(keyword => text.includes(keyword)) || confirmedRpgSwitch) {
      this.serverLocationHint = 'rpg';
      this.needsServerReselect = false;
      this.pendingRpgSwitchAt = 0;
      this.lastHubIndicatorAt = 0;
      // Đã xác nhận ở trong cụm RPG: gỡ lý do tạm dừng kỹ năng vì Hub.
      this.resumeSkillCycle('hub');
    } else if (hubKeywords.some(keyword => text.includes(keyword))) {
      const wasHub = this.serverLocationHint === 'hub';
      this.serverLocationHint = 'hub';
      this.needsServerReselect = true;
      this.lastHubIndicatorAt = Date.now();
      // Đang ở Hub: dừng ngay chu kỳ kỹ năng để không spam kỹ năng và để bot
      // rảnh tay cầm La Bàn quay lại cụm RPG.
      this.pauseSkillCycle('hub');
      if (!wasHub) this.requestHubRecovery();
    }
    else if (clearUnknown && this.serverLocationHint === 'unknown') {
      // Không còn dấu hiệu Hub (bảng điểm đã đổi): tự mở lại kỹ năng; nếu bot
      // vẫn ở Hub, lần quét sau phát hiện từ khóa sẽ tạm dừng lại ngay.
      this.resumeSkillCycle('hub');
    }
    return this.serverLocationHint;
  }

  // Vào lại cụm RPG ngay khi vừa phát hiện Hub (qua tin nhắn hoặc bảng điểm).
  // Bộ hẹn giờ chống spam (nextFarmRecoveryAt / lastHubRecoveryAt) tự chặn nếu
  // bot vừa thử gần đây hoặc chuỗi phục hồi đang chạy.
  requestHubRecovery() {
    if (this.chestFarmHeld || this.isStopped || !this.bot || this.isRunningSequence || this.isHandlingRespawn) return;
    if (config.settings?.autoFarmRecovery === false || this.config.autoFarmRecovery === false) return;
    const now = Date.now();
    if (now < this.nextFarmRecoveryAt || now - this.lastHubRecoveryAt < 10000) return;
    this.lastHubRecoveryAt = now;
    this.nextFarmRecoveryAt = now + 15000;
    this.farmDriftSamples = 0;
    this.log('[TỰ PHỤC HỒI]', 'Vừa phát hiện bot ở Hub/Lobby; đang vào lại cụm RPG ngay...', colors.yellow, '#f59e0b');
    this.runSequence({ preserveFarmPosition: Boolean(this.farmPosition) });
  }

  getScoreboardPresenceText(botInstance) {
    const sidebar = botInstance?.scoreboard?.sidebar;
    if (!sidebar) return '';
    const lines = (sidebar.items || []).map(item => {
      try { return item.displayName?.toString?.() || item.name || ''; }
      catch { return item.name || ''; }
    });
    return [sidebar.title || '', ...lines].join(' ');
  }

  getPlayerKillerFromDeathMessage(rawText) {
    const text = String(rawText || '')
      .replace(/§[0-9a-fk-or]/gi, '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const ownName = String(this.username || '').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!text || !ownName) return null;

    const escapedName = ownName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const playerName = '([a-z0-9_]{1,16})';
    const victim = `(?:you|ban|${escapedName})`;
    const patterns = [
      new RegExp(`${victim}\\b.{0,50}?(?:was\\s+|were\\s+|got\\s+)?(?:slain|killed|murdered)\\s+by\\s+${playerName}\\b`),
      new RegExp(`${victim}\\b.{0,40}?(?:da\\s+)?bi\\s+${playerName}\\s+(?:da\\s+)?(?:giet|ha\\s+guc|tieu\\s+diet)\\b`),
      new RegExp(`${playerName}\\s+(?:da\\s+)?(?:killed|slew|murdered|giet|ha\\s+guc|tieu\\s+diet)\\s+${victim}\\b`),
      new RegExp(`(?:slain|killed|murdered|giet|ha\\s+guc)\\s+${victim}\\s+(?:by|boi)\\s+${playerName}\\b`)
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match?.[1] && match[1] !== ownName) return match[1];
    }

    // Fallback for server templates with ranks/colors interleaved around names:
    // require our username, a death verb, and exactly one other online player.
    const hasOwnName = new RegExp(`\\b${escapedName}\\b`).test(text) || /\b(?:you|ban)\b/.test(text);
    const hasDeathVerb = /\b(?:slain|killed|murdered|giet|ha\s+guc|tieu\s+diet|chet|tu\s+tran)\b/.test(text);
    if (!hasOwnName || !hasDeathVerb) return null;
    const otherPlayers = Object.keys(this.bot?.players || {}).filter(name => {
      const normalized = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (!normalized || normalized === ownName) return false;
      return new RegExp(`\\b${normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(text);
    });
    return otherPlayers.length === 1 ? otherPlayers[0] : null;
  }

  recordPlayerKill(killerName) {
    const key = String(killerName).toLowerCase();
    const count = (this.playerKillCounts.get(key) || 0) + 1;
    this.playerKillCounts.set(key, count);
    const limit = Math.max(1, Math.min(3, Number(config.settings?.samePlayerKillLimit) || 3));
    this.log('[PVP]', `Bị ${killerName} hạ gục ${count}/${limit} lần.`, colors.yellow, '#f59e0b');
    if (count >= limit && !this.isStopped) {
      this.log('[TỰ DỪNG]', `Bot ${this.username} đã bị ${killerName} hạ gục ${limit} lần; chỉ bot này sẽ dừng.`, colors.red, '#ef4444');
      this.stop();
    }
  }

  startPositionMonitor(botInstance) {
    if (this.positionMonitor) clearInterval(this.positionMonitor);
    // Dùng đúng chu kỳ kiểm tra vị trí trong phần cài đặt (5 giây đến 5 phút).
    // Mặc định 10 giây; ví dụ 30 giây sẽ retry Hub theo đúng nhịp đó.
    const intervalMs = Math.max(5000, Math.min(Number(config.settings?.positionCheckIntervalMs) || 10000, 300000));
    this.positionMonitor = setInterval(() => {
      if (this.chestFarmHeld || this.bot !== botInstance || !botInstance.entity?.position || this.isRunningSequence || this.isHandlingRespawn) return;
      if (config.settings?.autoFarmRecovery === false || this.config.autoFarmRecovery === false) return;
      this.updateServerLocationHint(this.getScoreboardPresenceText(botInstance), true);
      if (Date.now() < this.nextFarmRecoveryAt) return;
      const now = Date.now();
      const hubRetryIntervalMs = intervalMs;
      // 1) CHỈ khi có bằng chứng bot thực sự ở Hub/Lobby (tin nhắn máy chủ
      //    hoặc bảng điểm ghi từ khóa Hub) mới chạy chuỗi vào lại RPG.
      if (this.serverLocationHint === 'hub' || this.needsServerReselect) {
        if (now - this.lastHubRecoveryAt >= hubRetryIntervalMs) {
          this.lastHubRecoveryAt = now;
          this.nextFarmRecoveryAt = now + hubRetryIntervalMs;
          this.farmDriftSamples = 0;
          this.log('[TỰ PHỤC HỒI]', this.serverLocationHint === 'hub'
            ? 'Bot đang ở Hub/Lobby; đang vào lại cụm RPG...'
            : 'Chưa xác nhận bot đã vào RPG; đang thử lại lệnh chuyển cụm...', colors.yellow, '#f59e0b');
          this.runSequence({ preserveFarmPosition: Boolean(this.farmPosition) });
        }
        return;
      }
      // 2) Không ở Hub và chưa từng ghi nhận điểm farm: chỉ ghi nhớ vị trí
      //    hiện tại làm chuẩn, KHÔNG tự phục hồi khi chưa có gì lệch.
      if (!this.farmPosition) {
        this.rememberFarmPosition();
        return;
      }
      // 3) CHỈ khi tọa độ lệch khỏi điểm farm chuẩn mới gửi /home + /sit
      //    để đưa bot trở lại chỗ treo farm.
      const p2 = botInstance.entity.position;
      const distance = Math.hypot(p2.x - this.farmPosition.x, p2.y - this.farmPosition.y, p2.z - this.farmPosition.z);
      // Combat knockback and normal mob farming can briefly move a bot several
      // blocks. Require a meaningful, sustained displacement before recovery.
      const threshold = Math.max(2, Number(config.settings?.farmDriftDistance) || 6);
      const confirmSamplesValue = Number(config.settings?.farmDriftConfirmSamples) || 2;
      const confirmSamples = Math.max(2, Math.min(5, Math.floor(confirmSamplesValue)));
      if (distance > threshold) {
        this.farmDriftSamples += 1;
        if (this.farmDriftSamples < confirmSamples) return;
        this.farmDriftSamples = 0;
        this.log('[TỰ PHỤC HỒI]', `Bot lệch hơn ${threshold} block liên tiếp ${confirmSamples} lần (${distance.toFixed(1)} block); gửi /home + /sit về chỗ farm.`, colors.yellow, '#f59e0b');
        this.nextFarmRecoveryAt = Date.now() + 15000;
        this.resumeFarmAtHome();
      } else {
        this.farmDriftSamples = 0;
      }
    }, intervalMs);
    this.positionMonitor.unref?.();
  }

  handleStorageCapacityMessage(message) {
    if (this.chestFarmHeld || this.config.autoStorageTransfer !== true) return;

    const plain = String(message)
      .replace(/§(?:#[0-9a-f]{6}|[0-9a-fk-or])/gi, '')
      .replace(/\u00a0/g, ' ');
    const match = plain.match(/\[Kho\]\s*Đã\s*cất\s+[\d,.]+\s*x\s+([^\s()]+)\s*\(([\d,.]+)\s*\/\s*([\d,.]+)\)/i);
    if (!match) return;

    const itemFromLog = match[1];
    const current = Number(match[2].replace(/[,.]/g, ''));
    const capacity = Number(match[3].replace(/[,.]/g, ''));
    if (!Number.isSafeInteger(current) || !Number.isSafeInteger(capacity) || capacity < 1) return;

    const configuredThreshold = Number(this.config.storageTransferThresholdPercent);
    const thresholdPercent = Number.isInteger(configuredThreshold) && configuredThreshold >= 1 && configuredThreshold <= 100
      ? configuredThreshold
      : 95;
    const triggerAt = Math.floor(capacity * thresholdPercent / 100);

    if (current <= triggerAt) {
      this.fullStorageItems.delete(itemFromLog);
      this.storageTransferRetryAfter.delete(itemFromLog);
      return;
    }

    const recipient = String(this.config.storageTransferIgn || '').trim();
    const itemType = String(this.config.storageTransferItemType || itemFromLog).trim();
    const quantity = Number(this.config.storageTransferQuantity) || current;
    const template = String(this.config.storageTransferCommandTemplate || '').trim();
    const needsRecipient = /\{ig\}/i.test(template);
    const needsItemType = /\{loai_mob\}/i.test(template);
    const needsQuantity = /\{so_luong\}/i.test(template);
    if (!template || !/^\/kho\s+chuyen(?:\s|$)/i.test(template) || /[\r\n]/.test(template) || template.length > 240) {
      this.log('[TỰ CHUYỂN KHO]', 'Kho đầy nhưng chưa có lệnh hợp lệ; hãy nhập lệnh /kho chuyen trong cấu hình bot.', colors.yellow, '#f59e0b');
      return;
    }
    if (needsRecipient && !/^[A-Za-z0-9_]{1,16}$/.test(recipient)) {
      this.log('[TỰ CHUYỂN KHO]', 'Lệnh cần biến {ig}; hãy cấu hình IGN người nhận hợp lệ.', colors.yellow, '#f59e0b');
      return;
    }
    if ((needsItemType && !/^[A-Za-z0-9_:.-]{1,80}$/.test(itemType)) ||
        (needsQuantity && (!Number.isSafeInteger(quantity) || quantity < 1))) {
      this.log('[TỰ CHUYỂN KHO]', 'Kho đầy nhưng loại item hoặc số lượng chưa hợp lệ; chưa gửi lệnh.', colors.yellow, '#f59e0b');
      return;
    }

    const command = template
      .replace(/\{ig\}/gi, recipient)
      .replace(/\{loai_mob\}/gi, itemType)
      .replace(/\{so_luong\}/gi, String(quantity))
      .trim();
    if (!/^\/kho\s+chuyen(?:\s|$)/i.test(command) || /[\r\n]/.test(command) || command.length > 240) {
      this.log('[TỰ CHUYỂN KHO]', 'Kho đầy nhưng mẫu lệnh không hợp lệ; cần bắt đầu bằng /kho chuyen và chỉ có một dòng.', colors.red, '#ef4444');
      return;
    }
    if (!this.bot || this.status !== 'online') {
      this.log('[TỰ CHUYỂN KHO]', 'Kho đầy nhưng bot chưa online; không thể gửi lệnh.', colors.yellow, '#f59e0b');
      return;
    }

    try {
      this.bot.chat(command);
      // Do not lock this item after an attempt: the server may reject the
      // command during its own 120-second cooldown, and each later >threshold
      // storage log must trigger another attempt.
      this.pendingStorageTransfer = { item: itemFromLog, sentAt: Date.now() };
      this.log('[TỰ CHUYỂN KHO]', `Kho vượt ngưỡng ${thresholdPercent}% (${current}/${capacity}, ngưỡng ${triggerAt}); đã gửi lệnh chuyển kho bạn cấu hình.`, colors.green, '#10b981');
    } catch (err) {
      this.fullStorageItems.delete(itemFromLog);
      this.storageTransferRetryAfter.set(itemFromLog, Date.now() + 5000);
      this.log('[LỖI TỰ CHUYỂN KHO]', `Không gửi được lệnh: ${err.message}`, colors.red, '#ef4444');
    }
  }

  handleStorageTransferRejection(message) {
    const normalized = String(message || '')
      .replace(/§(?:#[0-9a-f]{6}|[0-9a-fk-or])/gi, '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    const pending = this.pendingStorageTransfer;
    if (!pending || Date.now() - pending.sentAt > 120000) return;

    const cooldownNotice = /(cooldown|thoi gian cho|cho den|cho them|moi.{0,30}(?:chuyen kho|chuyen|lan)|(?:chuyen kho|chuyen).{0,30}(?:sau|trong|giay|second)|\b\d+\s*(?:s|giay|seconds?)\b|\b2\s*minutes?\b)/i.test(normalized);
    const insufficientItemsNotice = /(khong du vat pham|not enough items|insufficient items)/i.test(normalized);
    if (!cooldownNotice && !insufficientItemsNotice) return;

    this.fullStorageItems.delete(pending.item);
    this.pendingStorageTransfer = null;
    this.log('[TỰ CHUYỂN KHO]', cooldownNotice
      ? `Máy chủ đang giới hạn tần suất chuyển kho cho ${pending.item}; bot sẽ tiếp tục gửi lệnh mỗi khi log kho vượt ngưỡng.`
      : `Máy chủ báo thiếu vật phẩm cho ${pending.item}; bot sẽ tiếp tục xử lý theo các log kho mới.`, colors.yellow, '#f59e0b');
  }

  // Chu kỳ dùng kỹ năng: lần lượt chuyển tay phải sang các ô đã tích,
  // mỗi ô giữ đúng số giây người dùng đặt rồi chuyển sang ô kế tiếp.
  stopSkillCycle(silent = false) {
    if (this.skillCycleTimer) {
      clearTimeout(this.skillCycleTimer);
      this.skillCycleTimer = null;
    }
    this.skillCycleIndex = 0;
    this.skillCycleSteps = null;
    if (!silent) {
      this.log('[KỸ NĂNG]', 'Đã tắt chu kỳ dùng kỹ năng.', colors.yellow, '#f59e0b');
      this.broadcastStats();
    }
  }

  // Tạm dừng chu kỳ với nhiều lý do có thể chồng nhau (chuỗi phục hồi, hồi
  // sinh, đang ở Hub, mất kết nối). Các lý do độc lập: chỉ khi lý do cuối
  // cùng được gỡ, chu kỳ mới chạy tiếp — tránh spam kỹ năng giữa Hub và
  // tránh đổi ô hotbar giữa lúc chuỗi phục hồi cần cầm La Bàn.
  pauseSkillCycle(reason = 'sequence') {
    const wasFullyPaused = this.skillCyclePauseReasons.size > 0;
    const added = !this.skillCyclePauseReasons.has(reason);
    this.skillCyclePauseReasons.add(reason);
    if (this.skillCycleTimer) {
      clearTimeout(this.skillCycleTimer);
      this.skillCycleTimer = null;
    }
    if (added && !wasFullyPaused && this.skillCycleSteps) {
      const labels = { sequence: 'chuỗi phục hồi', respawn: 'hồi sinh', hub: 'đang ở Hub', offline: 'mất kết nối', chest: 'kiểm tra rương' };
      this.log('[KỸ NĂNG]', `Tạm dừng chu kỳ kỹ năng (${labels[reason] || reason}).`, colors.yellow, '#f59e0b');
      this.broadcastStats();
    }
  }

  resumeSkillCycle(reason = 'sequence') {
    if (!this.skillCyclePauseReasons.delete(reason)) return;
    if (this.skillCyclePauseReasons.size) return;
    if (!this.skillCycleSteps || !this.bot) return;
    this.log('[KỸ NĂNG]', 'Chạy lại chu kỳ kỹ năng.', colors.cyan, '#06b6d4');
    this.broadcastStats();
    this.runSkillCycleStep(this.skillCycleIndex);
  }

  runSkillCycleStep(i) {
    const steps = this.skillCycleSteps;
    if (!steps || !steps.length) return;
    if (!this.bot) { this.stopSkillCycle(true); return; }
    // Đang bị tạm dừng, hoặc chuỗi phục hồi/hồi sinh đang cần cầm La Bàn và
    // ô treo: không đổi ô. pause/resume sẽ tự kích hoạt lại bước kế tiếp khi
    // mọi lý do tạm dừng được gỡ (không cần hẹn giờ dò lại ở đây).
    if (this.skillCyclePauseReasons.size || this.isRunningSequence || this.isHandlingRespawn) return;
    try {
      const step = steps[i % steps.length];
      this.skillCycleIndex = i;
      this.bot.setQuickBarSlot(step.slot - 1);
      this.log('[KỸ NĂNG]', `Chuyển tay phải sang ô kỹ năng ${step.slot} (giữ ${step.seconds}s).`, colors.cyan, '#06b6d4');
      this.skillCycleTimer = setTimeout(() => this.runSkillCycleStep(i + 1), step.seconds * 1000);
      this.skillCycleTimer?.unref?.();
    } catch (e) {
      this.log('[LỖI]', e.message, colors.red, '#ef4444');
    }
  }

  // Mỗi ô kỹ năng có thời gian riêng; hết danh sách thì lặp lại từ ô đầu.
  startSkillCycle(slots) {
    if (!this.bot) {
      this.log('[LỖI]', 'Bot chưa online nên chưa dùng được kỹ năng.', colors.red, '#ef4444');
      return;
    }
    const clamp = (v, fallback) => Math.max(1, Math.min(600, Math.round(Number(v)) || fallback));
    // Danh sách ô kỹ năng: [{ slot, seconds }]. Hỗ trợ cả dạng mảng số cũ.
    const raw = Array.isArray(slots) && slots.length ? slots : [1, 2, 3, 4];
    const steps = raw
      .map(item => (item && typeof item === 'object')
        ? { slot: Number(item.slot), seconds: clamp(item.seconds, 5) }
        : { slot: Number(item), seconds: 5 })
      .filter(s => s.slot >= 1 && s.slot <= 4)
      .sort((a, b) => a.slot - b.slot);
    if (!steps.length) {
      this.log('[LỖI]', 'Chưa tích ô kỹ năng nào để dùng.', colors.red, '#ef4444');
      return;
    }
    this.stopSkillCycle(true);
    this.skillCycleSteps = steps;
    this.skillCycleIndex = 0;
    const list = steps.map(s => `${s.slot}(${s.seconds}s)`).join(' → ');
    this.log('[KỸ NĂNG]', `Bật chu kỳ dùng kỹ năng: ${list} → lặp lại.`, colors.magenta, '#d946ef');
    this.broadcastStats();
    if (this.skillCyclePauseReasons.size) {
      this.log('[KỸ NĂNG]', 'Chuỗi phục hồi/Hub đang diễn ra; chu kỳ sẽ tự chạy khi bot về lại cụm RPG.', colors.yellow, '#f59e0b');
      return;
    }
    this.runSkillCycleStep(0);
  }

  setChestCheck(status, message) {
    this.chestCheck = { status, message };
    broadcast('bot_chest_check', { botId: this.id, ...this.chestCheck });
  }

  stopChestCheck(message = 'Đã yêu cầu dừng kiểm tra rương.') {
    this.chestCheckController?.abort(new Error(message));
  }

  async startChestCheck() {
    if (this.chestCheckController) return;
    const bot = this.bot;
    if (this.status !== 'online' || !bot?.entity?.position) {
      this.setChestCheck('error', 'Bot cần online trong game để kiểm tra rương.');
      return;
    }
    let settings;
    try {
      settings = normalizeChestCheckSettings(this.config.chestCheck);
      if (!settings.sukerPosition || !settings.chestPosition) {
        throw new Error('Hãy lưu tọa độ hộp Suker và Rương Mùa Vàng trước.');
      }
    } catch (error) {
      this.setChestCheck('error', error.message);
      return;
    }

    const controller = new AbortController();
    this.chestCheckController = controller;
    this.chestFarmHeld = true;
    this.pauseSkillCycle('chest');
    this.setChestCheck('running', 'Chờ thao tác farm đang chạy kết thúc…');
    let status = 'ok';
    let message = 'Đã kiểm tra rương. Xem kết quả trong nhật ký của bot.';
    try {
      const waitUntil = Date.now() + 30000;
      while (this.isRunningSequence || this.isHandlingRespawn) {
        controller.signal.throwIfAborted();
        if (Date.now() >= waitUntil) throw new Error('Thao tác farm chưa kết thúc nên chưa thể mở menu.');
        await sleep(100);
      }
      controller.signal.throwIfAborted();
      if (this.bot !== bot) throw new Error('Phiên Minecraft đã thay đổi.');
      await runChestCheck(bot, settings, {
        signal: controller.signal,
        report: update => {
          this.setChestCheck('running', update);
          this.log('[QUAY RƯƠNG]', update, colors.cyan, '#06b6d4');
        }
      });
      controller.signal.throwIfAborted();
    } catch (error) {
      status = controller.signal.aborted ? 'stopped' : 'error';
      message = error.message;
    } finally {
      this.chestCheckController = null;
      if (this.chestFarmHeld && this.bot === bot) {
        message += ' Bấm Chạy chuỗi farm để quay lại farm.';
      }
      this.setChestCheck(status, message);
      this.log('[QUAY RƯƠNG]', message, status === 'error' ? colors.red : colors.cyan);
    }
  }

  handleCommand(cmd, value) {
    if (!cmd) return;
    if (cmd === 'start') { this.start(); return; }
    if (cmd === 'stop') { this.stop(); return; }
    if (cmd === 'restart') { this.restart(); return; }
    if (cmd === 'chest_check_start') { void this.startChestCheck(); return; }
    if (cmd === 'chest_check_stop') { this.stopChestCheck(); return; }
    if (this.chestCheckController) {
      this.log('[QUAY RƯƠNG]', 'Dừng kiểm tra rương trước khi gửi thao tác khác.', colors.yellow, '#f59e0b');
      return;
    }
    if (cmd === 'farm' || cmd === 'redo') {
      this.chestFarmHeld = false;
      void this.runSequence();
      this.resumeSkillCycle('chest');
      return;
    }

    if (cmd === 'home') {
      if (this.bot && this.config.homeCommand) {
        this.bot.chat(this.config.homeCommand);
        this.log('[LỆNH]', `Đã gửi: ${this.config.homeCommand}`, colors.magenta, '#d946ef');
      }
      return;
    }

    if (cmd === 'sit') {
      if (this.bot && this.config.sitCommand) {
        this.bot.chat(this.config.sitCommand);
        setTimeout(() => {
          try {
            const slotIndex = (this.config.holdHotbarSlot ? this.config.holdHotbarSlot - 1 : 4);
            this.bot.setQuickBarSlot(slotIndex);
          } catch {}
        }, 1000);
        this.log('[LỆNH]', `Đã gửi: ${this.config.sitCommand}`, colors.magenta, '#d946ef');
      }
      return;
    }

    if (cmd === 'slot5') {
      if (this.bot) {
        try {
          const slotIndex = (this.config.holdHotbarSlot ? this.config.holdHotbarSlot - 1 : 4);
          this.bot.setQuickBarSlot(slotIndex);
          this.log('[HOTBAR]', `Đã chuyển tay cầm sang ô số ${slotIndex + 1}!`, colors.cyan, '#06b6d4');
        } catch (e) {
          this.log('[LỖI]', e.message, colors.red, '#ef4444');
        }
      }
      return;
    }

    if (cmd === 'skill') {
      const slots = Array.isArray(value) ? value : (value && typeof value === 'object' ? value.slots : null);
      this.startSkillCycle(slots);
      // Lưu mô hình kỹ năng riêng cho bot này: các ô + số giây + trạng thái
      // bật, để tự khôi phục lại sau khi restart hoặc kết nối lại.
      if (this.skillCycleSteps) updateAndSaveBotConfig(this.id, { skillCycleEnabled: true, skillSlots: this.skillCycleSteps });
      return;
    }

    if (cmd === 'skill_off') {
      this.stopSkillCycle();
      updateAndSaveBotConfig(this.id, { skillCycleEnabled: false });
      return;
    }

    if (cmd === 'skill1' || cmd === 'skill2' || cmd === 'skill3' || cmd === 'skill4') {
      if (this.bot) {
        try {
          const slotIndex = Number(cmd.slice(-1)) - 1; // ô 1..4
          this.bot.setQuickBarSlot(slotIndex);
          this.log('[KỸ NĂNG]', `Chuyển tay phải sang ô kỹ năng ${slotIndex + 1}.`, colors.cyan, '#06b6d4');
        } catch (e) {
          this.log('[LỖI]', e.message, colors.red, '#ef4444');
        }
      }
      return;
    }

    if (cmd === 'rpg') {
      if (this.bot) {
        this.bot.chat('/server khyxrpg');
        this.log('[LỆNH]', 'Đã gửi /server khyxrpg để vào cụm RPG.', colors.green, '#10b981');
      }
      return;
    }

    if (!this.bot || !this.bot.entity || this.status !== 'online') {
      this.log('[LỖI CHAT]', 'Bot chưa online trong game; nội dung chưa được gửi.', colors.red, '#ef4444');
      return;
    }
    try {
      this.bot.chat(cmd);
      this.log('[BẠN GỬI]', redactCommand(cmd), colors.magenta, '#d946ef');
    } catch (err) {
      this.log('[LỖI CHAT]', `Không gửi được nội dung: ${err.message}`, colors.red, '#ef4444');
    }
  }

  getInfo() {
    return {
      id: this.id,
      username: this.username,
      enabled: this.config.enabled !== false,
      status: this.status,
      statusLabel: this.statusLabel,
      stats: this.stats,
      chestCheck: this.chestCheck,
      skillCycleOn: Boolean(this.skillCycleSteps),
      config: (() => {
        const safe = { ...this.config, loginConfigured: Boolean(botSecrets[this.id] || this.config.loginCommand) };
        delete safe.loginCommand;
        return safe;
      })()
    };
  }
}

// 4. Quản lý danh sách Bot (BotPool)
const botsMap = new Map();

// Lưu cấu hình riêng của một bot (ví dụ mô hình kỹ năng) vào config.json mà
// không làm gián đoạn các bot khác đang chạy.
function updateAndSaveBotConfig(botId, patch, event = 'bot_skill_config') {
  const savedBot = (config.bots || []).find(bot => bot.id === botId);
  if (!savedBot) return false;
  const nextConfig = {
    ...config,
    bots: config.bots.map(bot => bot.id === botId ? { ...bot, ...patch } : bot)
  };
  if (!saveConfig(nextConfig)) return false;
  const managedBot = botsMap.get(botId);
  if (managedBot) Object.assign(managedBot.config, patch);
  broadcast(event, { botId, config: patch });
  return true;
}

function initBots() {
  botsMap.forEach(b => b.stop());
  botsMap.clear();

  if (Array.isArray(config.bots)) {
    config.bots.forEach(botCfg => {
      const managedBot = new ManagedBot(botCfg, config.server);
      botsMap.set(botCfg.id, managedBot);
    });
  }
}

async function startAllBots() {
  const list = Array.from(botsMap.values());
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    if (b.config.enabled !== false) {
      b.start();
      const delay = config.settings?.delayBetweenBotsMs || 4000;
      if (i < list.length - 1) {
        await sleep(delay);
      }
    }
  }
}

function stopAllBots() {
  botsMap.forEach(b => b.stop());
}

function restartAllBots() {
  stopAllBots();
  setTimeout(() => {
    startAllBots();
  }, 2000);
}

initBots();

// 5. REST APIs cho Web Client
app.get('/api/config', (req, res) => {
  res.json(safeConfigForClient());
});

app.get('/api/session', (req, res) => {
  res.json({ loginRequired: !isLocalDevelopment(req) });
});

function dashboardState() {
  return {
    server: config.server,
    settings: config.settings,
    bots: Array.from(botsMap.values()).map(bot => bot.getInfo()),
    supportedClientVersions,
    defaultClientVersion: defaultClientVersion(config.server)
  };
}

app.get('/api/bots', (_req, res) => res.json(dashboardState()));

app.post('/api/bots/:botId/chest-check-config', (req, res) => {
  const bot = botsMap.get(req.params.botId);
  if (!bot) return res.status(404).json({ success: false, error: 'Không tìm thấy bot.' });
  if (bot.chestCheckController) {
    return res.status(409).json({ success: false, error: 'Hãy dừng kiểm tra trước khi đổi cấu hình rương.' });
  }
  let settings;
  try {
    settings = normalizeChestCheckSettings(req.body);
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
  if (!updateAndSaveBotConfig(bot.id, { chestCheck: settings }, 'bot_chest_check_config')) {
    return res.status(500).json({ success: false, error: 'Không lưu được cấu hình quay rương.' });
  }
  res.json({ success: true, settings });
});

// Credentials are never included in config/list/init payloads. The selected
// bot's saved game login can only be fetched through the authenticated API.
app.get('/api/bots/:botId/credential', (req, res) => {
  const managedBot = botsMap.get(req.params.botId);
  if (!managedBot) return res.status(404).json({ error: 'Không tìm thấy bot.' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ username: managedBot.username, loginCommand: botSecrets[managedBot.id] || '' });
});

// Update only the selected bot's storage transfer settings without replacing
// its Mineflayer connection.
app.post('/api/bots/:botId/storage-transfer', (req, res) => {
  const managedBot = botsMap.get(req.params.botId);
  const savedBot = (config.bots || []).find(bot => bot.id === req.params.botId);
  if (!managedBot || !savedBot) return res.status(404).json({ success: false, error: 'Không tìm thấy bot.' });

  const autoStorageTransfer = req.body?.autoStorageTransfer === true;
  const storageTransferCommandTemplate = String(req.body?.storageTransferCommandTemplate || '').trim();
  const storageTransferThresholdPercent = Number(req.body?.storageTransferThresholdPercent ?? 95);
  if (!Number.isInteger(storageTransferThresholdPercent) || storageTransferThresholdPercent < 1 || storageTransferThresholdPercent > 100) {
    return res.status(400).json({ success: false, error: 'Ngưỡng chuyển kho phải là số nguyên từ 1 đến 100%.' });
  }
  if (storageTransferCommandTemplate.length > 240 || /[\r\n]/.test(storageTransferCommandTemplate) ||
      (storageTransferCommandTemplate && !/^\/kho\s+chuyen(?:\s|$)/i.test(storageTransferCommandTemplate))) {
    return res.status(400).json({ success: false, error: 'Lệnh cần bắt đầu bằng /kho chuyen, chỉ có một dòng và tối đa 240 ký tự.' });
  }
  if (autoStorageTransfer && !storageTransferCommandTemplate) {
    return res.status(400).json({ success: false, error: 'Hãy nhập lệnh trước khi bật tự chuyển kho.' });
  }
  if (autoStorageTransfer && /\{ig\}/i.test(storageTransferCommandTemplate)) {
    return res.status(400).json({ success: false, error: 'Không còn ô tên người nhận. Hãy nhập tên người nhận trực tiếp trong lệnh.' });
  }

  const settings = { autoStorageTransfer, storageTransferIgn: '', storageTransferCommandTemplate, storageTransferThresholdPercent };
  const transferSettingsChanged = managedBot.config.autoStorageTransfer !== settings.autoStorageTransfer ||
    managedBot.config.storageTransferCommandTemplate !== settings.storageTransferCommandTemplate;
  const nextConfig = {
    ...config,
    bots: config.bots.map(bot => bot.id === req.params.botId ? { ...bot, ...settings } : bot)
  };
  if (!saveConfig(nextConfig)) return res.status(500).json({ success: false, error: 'Không thể lưu cấu hình chuyển kho.' });
  Object.assign(managedBot.config, settings);
  if (transferSettingsChanged) {
    managedBot.fullStorageItems.clear();
    managedBot.storageTransferRetryAfter.clear();
    managedBot.pendingStorageTransfer = null;
  }
  broadcast('bot_storage_transfer_updated', { botId: req.params.botId, settings });
  res.json({ success: true, settings });
});

app.post('/api/config', (req, res) => {
  const newConfig = req.body;
  if (!newConfig?.server || typeof newConfig.server !== 'object' || Array.isArray(newConfig.server)) {
    return res.status(400).json({ success: false, error: 'Dữ liệu không hợp lệ' });
  }
  const requestedVersion = newConfig.server.clientVersion;
  if (requestedVersion && requestedVersion !== config.server?.clientVersion && !supportedClientVersions.includes(requestedVersion)) {
    return res.status(400).json({ success: false, error: 'Phiên bản kết nối này chưa được hỗ trợ.' });
  }
  if (!requestedVersion) delete newConfig.server.clientVersion;

  const wasRunning = new Set(Array.from(botsMap.values())
    .filter(bot => bot.bot || ['connecting', 'online', 'reconnecting'].includes(bot.status))
    .map(bot => bot.id));
  if (!saveConfig(newConfig)) return res.status(500).json({ success: false, error: 'Không lưu được cấu hình.' });
  initBots();
  // Applying settings replaces the bot wrappers. Reconnect only those that
  // were active before the save; keep intentionally stopped bots stopped.
  void (async () => {
    const delay = Math.max(1000, Number(config.settings?.delayBetweenBotsMs) || 4000);
    let started = 0;
    for (const botId of wasRunning) {
      const bot = botsMap.get(botId);
      if (!bot || bot.config.enabled === false) continue;
      if (started > 0) await sleep(delay);
      bot.start();
      started += 1;
    }
  })();
  broadcast('all_update', { config: safeConfigForClient() });
  res.json({ success: true });
});

// Lưu mô hình kỹ năng riêng của một bot (các ô + số giây) mà không cần bật
// chu kỳ và không làm gián đoạn kết nối đang chạy.
app.post('/api/bots/:botId/skill-config', (req, res) => {
  const managedBot = botsMap.get(req.params.botId);
  const savedBot = (config.bots || []).find(bot => bot.id === req.params.botId);
  if (!managedBot || !savedBot) return res.status(404).json({ success: false, error: 'Không tìm thấy bot.' });

  const raw = Array.isArray(req.body?.skillSlots) ? req.body.skillSlots : [];
  const clamp = (v, fallback) => Math.max(1, Math.min(600, Math.round(Number(v)) || fallback));
  const slots = raw
    .map(item => (item && typeof item === 'object')
      ? { slot: Number(item.slot), seconds: clamp(item.seconds, 5) }
      : { slot: Number(item), seconds: 5 })
    .filter(s => s.slot >= 1 && s.slot <= 4)
    .sort((a, b) => a.slot - b.slot);
  if (!slots.length) {
    return res.status(400).json({ success: false, error: 'Hãy tích ít nhất một ô kỹ năng trước khi lưu.' });
  }

  // Chu kỳ đang bật thì giữ nguyên trạng thái bật; đang tắt thì vẫn chỉ lưu cấu hình.
  const patch = { skillSlots: slots, skillCycleEnabled: Boolean(managedBot.skillCycleSteps) };
  if (!updateAndSaveBotConfig(req.params.botId, patch)) {
    return res.status(500).json({ success: false, error: 'Không lưu được cấu hình kỹ năng.' });
  }
  res.json({ success: true, config: patch });
});

app.post('/api/bots/add', (req, res) => {
  const { username, loginCommand, homeCommand, sitCommand } = req.body;
  if (!username) {
    return res.status(400).json({ success: false, error: 'Thiếu tên bot' });
  }

  const newId = `bot_${Date.now()}`;
  const newBotCfg = {
    id: newId,
    enabled: true,
    username: username.trim(),
    auth: 'offline',
    autoAcceptResourcePack: true,
    loginCommand: loginCommand ? loginCommand.trim() : '',
    autoSelectRpg: true,
    homeCommand: homeCommand ? homeCommand.trim() : '/home',
    sitCommand: sitCommand ? sitCommand.trim() : '/sit',
    holdHotbarSlot: 5,
    delayAfterSpawnMs: 2000,
    delayAfterLoginMs: 2500,
    delayAfterHomeMs: 3500
  };

  config.bots.push(newBotCfg);
  if (!saveConfig(config)) return res.status(500).json({ success: false, error: 'Không lưu được cấu hình bot.' });

  const managedBot = new ManagedBot(newBotCfg, config.server);
  botsMap.set(newId, managedBot);
  managedBot.start();

  broadcast('bot_added', managedBot.getInfo());
  res.json({ success: true, bot: managedBot.getInfo() });
});

app.post('/api/bots/delete', (req, res) => {
  const { botId } = req.body;
  if (typeof botId !== 'string' || !botId.trim()) {
    return res.status(400).json({ success: false, error: 'Thiếu mã bot cần xóa.' });
  }

  const botIndex = config.bots.findIndex(item => item.id === botId);
  if (botIndex < 0) {
    return res.status(404).json({ success: false, error: 'Không tìm thấy bot này.' });
  }

  const nextConfig = {
    ...config,
    bots: config.bots.filter(item => item.id !== botId)
  };
  if (!saveConfig(nextConfig)) {
    return res.status(500).json({ success: false, error: 'Không lưu được cấu hình sau khi xóa bot.' });
  }

  const b = botsMap.get(botId);
  if (b) {
    b.stop();
    botsMap.delete(botId);
  }

  broadcast('bot_deleted', { botId });
  res.json({ success: true });
});

// 6. WebSocket Protocol
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'init', ...dashboardState() }));

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);
      
      if (data.type === 'command') {
        const { botId, command, value } = data;
        if (botId === 'all') {
          if (command === 'chest_check_start' || command === 'chest_check_stop') return;
          if (command === 'start') startAllBots();
          else if (command === 'stop') stopAllBots();
          else if (command === 'restart') restartAllBots();
          else {
            botsMap.forEach(b => b.handleCommand(command, value));
          }
        } else if (botsMap.has(botId)) {
          botsMap.get(botId).handleCommand(command, value);
        }
      } else if (data.type === 'get_bot_logs') {
        const b = botsMap.get(data.botId);
        if (b) {
          ws.send(JSON.stringify({
            type: 'bot_logs_history',
            botId: data.botId,
            logs: b.logs
          }));
        }
      }
    } catch (e) {
      console.error('Lỗi nhận WS message:', e);
    }
  });
});

// 7. Terminal CLI Input (nếu có TTY)
let rl = null;
if (process.stdin.isTTY) {
  rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });

  rl.on('line', (line) => {
    const input = line.trim();
    if (!input) return;

    if (input === 'exit' || input === 'quit') {
      shutdown();
      return;
    }

    if (input === 'start') { startAllBots(); return; }
    if (input === 'stop') { stopAllBots(); return; }
    if (input === 'restart') { restartAllBots(); return; }

    // Phát lệnh cho bot đầu tiên hoặc tất cả
    const firstBot = botsMap.values().next().value;
    if (firstBot) firstBot.handleCommand(input);
  });
}

function shutdown() {
  if (global.__botFarmDesktopShuttingDown) return;
  global.__botFarmDesktopShuttingDown = true;
  console.log('\n[THOÁT] Đang dừng tất cả bot và web dashboard...');
  stopAllBots();
  for (const client of wss.clients) client.close(1001, 'Dashboard đang tắt');
  wss.close();
  if (rl) rl.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

process.on('uncaughtException', (err) => {
  console.log(`[HỆ THỐNG] Lỗi ngoại lệ: ${err.message}`);
});

process.on('unhandledRejection', (reason) => {
  console.log(`[HỆ THỐNG] Lỗi Promise: ${reason}`);
});

// 8. Khởi động dashboard trước, sau đó tự nối lại các bot đang bật.
const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';

server.listen(PORT, HOST, () => {
  console.clear();
  console.log(`${colors.bright}${colors.cyan}╔════════════════════════════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.bright}${colors.yellow}║               ⚔️  Mr.Dinh and the bots  ⚔️                       ║${colors.reset}`);
  console.log(`${colors.bright}${colors.green}║        Hệ Thống Treo Farm Đa Bot Minecraft RPG 24/7           ║${colors.reset}`);
  console.log(`${colors.bright}${colors.magenta}║              👑 Tác Giả: Lê Như Đỉnh                           ║${colors.reset}`);
  console.log(`${colors.bright}${colors.cyan}╚════════════════════════════════════════════════════════════════╝${colors.reset}`);
  const address = server.address();
  const activePort = address && typeof address === 'object' ? address.port : PORT;
  console.log(`  🌐 ${colors.bright}GIAO DIỆN QUẢN TRỊ:${colors.reset} ${colors.yellow}http://localhost:${activePort}${colors.reset}`);
  console.log(`  👥 ${colors.dim}Số lượng bot đã cấu hình: ${botsMap.size} tài khoản${colors.reset}`);
  console.log(`  📱 ${colors.dim}Hỗ trợ điều khiển trên Điện Thoại & Máy tính 24/7${colors.reset}`);
  console.log(`  ⏸️  ${colors.bright}Bot đang dừng. Bấm CHẠY BOT / CHẠY TẤT CẢ để kết nối.${colors.reset}`);
  console.log(`${colors.cyan}----------------------------------------------------------------${colors.reset}\n`);
  if (typeof global.__botFarmDesktopServerReady === 'function') {
    global.__botFarmDesktopServerReady(activePort);
  }
});
