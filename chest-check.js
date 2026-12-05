const { setTimeout: delay } = require('node:timers/promises');
const createItem = require('prismarine-item');

const REACH = 4.5;
const KEY_NAME = /(?:chia khoa|key) mua vang/;
const PAPER_NAME = /tien giay\s+1[., ]?000/;
const CHEST_NAME = /ruong mua vang/;
const MERCHANT_NAME = /suker|(?:key|chia khoa) mua vang/;
const CONTAINER_BLOCKS = new Set(['chest', 'trapped_chest', 'ender_chest']);
const QUICK_OPEN_SLOT = 15; // Hàng 2, cột 7 trong menu rộng 9 ô.
const MAX_STACK = 64;
const KEYS_PER_PAPER = 5;

function normalizePosition(raw, label) {
  if (typeof raw !== 'string') throw new Error(`Tọa độ ${label} phải theo dạng x y z.`);
  const value = raw.trim();
  if (!value) return '';
  const parts = value.split(/\s+/);
  if (parts.length !== 3 || !parts.every(part => /^-?\d+$/.test(part)) ||
      parts.some(part => Math.abs(Number(part)) > 30000000)) {
    throw new Error(`Tọa độ ${label} cần đúng 3 số nguyên, theo thứ tự x y z.`);
  }
  return parts.map(Number).join(' ');
}

function normalizeChestCheckSettings(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Cấu hình quay rương không hợp lệ.');
  const { homeCommand = '', sukerPosition = '', chestPosition = '' } = raw;
  if (typeof homeCommand !== 'string' || /[\r\n]/.test(homeCommand) ||
      (homeCommand.trim() && !/^\/home(?: [\p{L}\p{N}_-]{1,64})?$/u.test(homeCommand.trim()))) {
    throw new Error('Lệnh đến điểm quay phải là /home hoặc /home tên_điểm.');
  }
  const settings = {
    homeCommand: homeCommand.trim(),
    sukerPosition: normalizePosition(sukerPosition, 'Suker'),
    chestPosition: normalizePosition(chestPosition, 'rương')
  };
  if (settings.sukerPosition && settings.sukerPosition === settings.chestPosition) {
    throw new Error('Tọa độ Suker và rương cần khác nhau.');
  }
  return settings;
}

function plainText(value, depth = 0) {
  if (value == null || depth > 12) return '';
  if (typeof value === 'string') {
    if (/^\s*[\[{"]/.test(value)) {
      try { return plainText(JSON.parse(value), depth + 1); } catch {}
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(entry => plainText(entry, depth + 1)).join(' ');
  if (typeof value !== 'object') return '';
  if (typeof value.type === 'string' && value.value !== undefined) return plainText(value.value, depth + 1);
  return [value.text, value.fallback, value.translate, value.extra, value.with]
    .map(entry => plainText(entry, depth + 1)).join(' ');
}

const SMALL_CAPS = new Map(Array.from('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡʏᴢ', (letter, i) =>
  [letter, 'abcdefghijklmnopqrstuvwyz'[i]]));

function normalizeText(value) {
  return Array.from(plainText(value).replace(/§[0-9a-fk-orx]/gi, '').toLowerCase().normalize('NFKD'), letter =>
    SMALL_CAPS.get(letter) ?? letter
  ).join('').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
}

function readItemName(item) {
  return item?.customName ?? item?.componentMap?.get('item_name')?.data ?? item?.displayName ?? item?.name;
}

function rangeTo(bot, point) {
  return bot.entity.position.offset(0, bot.entity.eyeHeight ?? 1.62, 0).distanceTo(point);
}

function asPoint(bot, coordinate) {
  return bot.entity.position.clone().set(...coordinate.split(' ').map(Number));
}

async function waitUntil(read, timeoutMs, signal, message) {
  const deadline = Date.now() + timeoutMs;
  do {
    signal.throwIfAborted();
    const result = read();
    if (result) return result;
    await delay(100, undefined, { signal });
  } while (Date.now() < deadline);
  throw new Error(message);
}

function rayTo(bot, point) {
  const eye = bot.entity.position.offset(0, bot.entity.eyeHeight ?? 1.62, 0);
  const direction = point.minus(eye);
  const range = Math.min(REACH, direction.norm() + 0.01);
  return bot.world.raycast(eye, direction.normalize(), range);
}

function blockAction(bot, position, label) {
  const block = bot.blockAt(position);
  if (!block || !CONTAINER_BLOCKS.has(block.name)) {
    throw new Error(`Không thấy block rương phù hợp cho ${label} tại ${position.toArray().join(' ')}.`);
  }
  const center = position.offset(0.5, 0.5, 0.5);
  const hit = rayTo(bot, center);
  if (!hit?.position.equals(position) || rangeTo(bot, center) > REACH) {
    throw new Error(`Block ${label} bị che hoặc nằm ngoài tầm tương tác.`);
  }
  const faces = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0]];
  if (!faces[hit.face] || !hit.intersect) throw new Error(`Không xác định được mặt tương tác của block ${label}.`);
  const direction = position.clone().set(...faces[hit.face]);
  const cursor = hit.intersect.minus(position);
  return async signal => {
    await bot.lookAt(center, true);
    signal.throwIfAborted();
    await bot.activateBlock(block, direction, cursor);
  };
}

function sukerAction(bot, position) {
  const center = position.offset(0.5, 0.5, 0.5);
  const nearby = Object.values(bot.entities).filter(entity =>
    entity?.isValid !== false && entity?.position && entity.position.distanceTo(center) <= 1.1 &&
    entity.type !== 'player' && (
      entity.name === 'villager' || entity.name === 'wandering_trader' ||
      (entity.name !== 'armor_stand' && MERCHANT_NAME.test(normalizeText(entity.customName ?? entity.displayName)))
    )
  );
  if (nearby.length > 1) throw new Error('Có nhiều thực thể gần tọa độ Suker. Hãy kiểm tra lại tọa độ.');
  const merchant = nearby[0];
  if (!merchant) return blockAction(bot, position, 'Suker');

  const aim = merchant.position.offset(0, 1, 0);
  const obstruction = rayTo(bot, aim);
  if (rangeTo(bot, aim) > REACH || obstruction) {
    throw new Error('Suker bị che hoặc nằm ngoài tầm tương tác.');
  }
  return async signal => {
    await bot.lookAt(aim, true);
    signal.throwIfAborted();
    await bot.activateEntity(merchant);
  };
}

async function inspectWindow(bot, action, inspect, label, signal) {
  signal.throwIfAborted();
  if (bot.currentWindow) throw new Error(`Hãy đóng menu đang mở trước khi kiểm tra ${label}.`);
  let window;
  let cleanup = () => {};
  const windowOpened = new Promise((resolve, reject) => {
    const onWindow = opened => {
      window = opened;
      resolve(opened);
    };
    const onAbort = () => reject(signal.reason);
    const timeout = setTimeout(() => reject(new Error(`Máy chủ chưa mở menu ${label}.`)), 8000);
    cleanup = () => {
      clearTimeout(timeout);
      bot.removeListener('windowOpen', onWindow);
      signal.removeEventListener('abort', onAbort);
    };
    bot.once('windowOpen', onWindow);
    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    await Promise.race([
      windowOpened,
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return action(signal);
      }).then(() => windowOpened)
    ]);
    signal.throwIfAborted();
    return await inspect(window);
  } finally {
    cleanup();
    if (window && bot.currentWindow === window) {
      await bot.closeWindow(window);
    } else if (!window && bot.currentWindow) {
      // An open_window landed without its slots. closeWindow would copy those
      // empty slots into the player's inventory, so close only the menu.
      const pending = bot.currentWindow;
      bot._client.write('close_window', { windowId: pending.id });
      bot.currentWindow = null;
      bot.emit('windowClose', pending);
    }
  }
}

async function inspectMerchant(bot, position, paperType, signal, report) {
  const received = new Map();
  const onTrades = packet => received.set(packet.windowId, packet.trades);
  bot._client.on('trade_list', onTrades);
  try {
    return await inspectWindow(bot, sukerAction(bot, position), async window => {
      const title = normalizeText(window.title);
      if (!title.includes('mua vang') || !['minecraft:villager', 'minecraft:merchant'].includes(window.type)) {
        throw new Error(`Menu tại vị trí Suker không khớp: ${plainText(window.title).trim() || window.type}.`);
      }
      const trades = await waitUntil(() => received.get(window.id), 4000, signal, 'Chưa đọc được danh sách đổi của Suker.');
      const Item = createItem(bot.registry);
      const match = trades.flatMap(trade => {
        const input = trade.inputItem1;
        if (trade.tradeDisabled || trade.inputItem2?.itemCount || input?.itemId !== paperType) return [];
        const price = input.itemCount + (trade.specialPrice ?? 0) +
          Math.max(0, Math.floor(input.itemCount * (trade.demand ?? 0) * (trade.priceMultiplier ?? 0)));
        if (!Number.isFinite(price) || price > 1) return [];
        const inputName = Array.isArray(input.components) ? readItemName(Item.fromNotch(input)) : null;
        if (inputName && normalizeText(inputName) !== 'paper' && !PAPER_NAME.test(normalizeText(inputName))) return [];
        const output = trade.outputItem && Item.fromNotch(trade.outputItem);
        return output?.count === KEYS_PER_PAPER && KEY_NAME.test(normalizeText(readItemName(output))) ? [output] : [];
      });
      if (match.length !== 1) throw new Error('Chưa xác nhận được đúng một dòng Suker đổi 1 tờ giấy lấy 5 chìa Mùa Vàng.');
      report('Suker: đã đọc được dòng đổi 1 tờ giấy lấy 5 chìa Mùa Vàng.');
      return match[0];
    }, 'Suker', signal);
  } finally {
    bot._client.removeListener('trade_list', onTrades);
  }
}

function countInventory(bot, key, report) {
  const { slots, inventoryStart, inventoryEnd } = bot.inventory;
  const inventory = slots.slice(inventoryStart, inventoryEnd);
  const explicitStackSize = key.componentMap?.get('max_stack_size')?.data;
  const stackSize = Number.isInteger(explicitStackSize) ? explicitStackSize : (key.stackSize || MAX_STACK);
  let keys = 0;
  let freeSpace = 0;
  for (const item of inventory) {
    if (!item) freeSpace += stackSize;
    else if (item.type === key.type && KEY_NAME.test(normalizeText(readItemName(item)))) {
      keys += item.count;
      freeSpace += Math.max(0, stackSize - item.count);
    }
  }
  const note = Number.isInteger(explicitStackSize) ? '' : ' theo cỡ chồng mặc định của vật phẩm';
  const estimatedPapers = Math.floor(freeSpace / KEYS_PER_PAPER);
  report(`Túi có ${keys} chìa Mùa Vàng. Ước tính thêm ${freeSpace} chìa${note}, tương đương ${estimatedPapers} tờ theo sức chứa chìa.`);
}

async function runChestCheck(bot, raw, { signal = new AbortController().signal, report = () => {} } = {}) {
  const settings = normalizeChestCheckSettings(raw);
  if (!settings.sukerPosition || !settings.chestPosition) {
    throw new Error('Cần lưu tọa độ của cả Suker và Rương Mùa Vàng.');
  }
  if (!bot.entity?.position || !bot.inventory || !bot.world) throw new Error('Bot chưa vào máy chủ.');
  // On older protocols Mineflayer closes containers with an additional sync click.
  if (!bot.supportFeature('stateIdUsed')) throw new Error('Phiên bản kết nối này chưa hỗ trợ kiểm tra rương.');
  if (bot.getControlState?.('sneak')) throw new Error('Bot cần đứng thẳng để mở menu quay rương.');
  if (bot.currentWindow) throw new Error('Hãy đóng menu đang mở trước khi kiểm tra quay rương.');
  signal.throwIfAborted();

  const suker = asPoint(bot, settings.sukerPosition);
  const chest = asPoint(bot, settings.chestPosition);
  const atTargets = () => [suker, chest].every(position => rangeTo(bot, position.offset(0.5, 0.5, 0.5)) <= REACH);
  if (!atTargets() && settings.homeCommand) {
    report('Đang đến điểm quay theo lệnh /home đã lưu.');
    bot.chat(settings.homeCommand);
    await waitUntil(atTargets, 15000, signal, 'Bot chưa tới nơi có thể tương tác với cả Suker và rương.');
  }
  if (!atTargets()) throw new Error('Bot chưa ở gần cả Suker và rương. Hãy chỉnh lệnh /home hoặc vị trí.');
  report('Đã xác nhận bot đứng trong tầm tương tác với điểm quay.');

  const paperType = await inspectWindow(bot, () => bot.chat('/atm'), window => {
    const options = window.slots.slice(0, window.inventoryStart);
    const paperOptions = options.filter(item => PAPER_NAME.test(normalizeText(readItemName(item))));
    if (paperOptions.length !== 1) throw new Error('Chưa tìm thấy đúng một ô Tiền giấy 1.000$ trong /atm.');
    report('ATM: đã tìm thấy ô Tiền giấy 1.000$.');
    return paperOptions[0].type ?? bot.registry.itemsByName.paper.id;
  }, 'ATM', signal);

  const key = await inspectMerchant(bot, suker, paperType, signal, report);
  await inspectWindow(bot, blockAction(bot, chest, 'rương'), window => {
    if (!CHEST_NAME.test(normalizeText(window.title))) throw new Error('Menu tại tọa độ rương không phải Rương Mùa Vàng.');
    const button = window.slots[QUICK_OPEN_SLOT];
    if (window.inventoryStart <= QUICK_OPEN_SLOT || !/mo nhanh\s*20\s*[x×]/.test(normalizeText(readItemName(button)))) {
      throw new Error('Chưa xác nhận được Mở Nhanh 20x tại hàng 2, cột 7.');
    }
    report('Rương Mùa Vàng: đã thấy Mở Nhanh 20x tại hàng 2, cột 7.');
  }, 'Rương Mùa Vàng', signal);
  countInventory(bot, key, report);
}

module.exports = { normalizeChestCheckSettings, runChestCheck };
