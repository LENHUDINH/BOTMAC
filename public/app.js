let ws = null;
let serverConfig = null;
let supportedClientVersions = [];
let defaultClientVersion = '';
let settingsConfig = null;
let bots = [];
let activeBotId = 'all'; // 'all' hoặc id của bot cụ thể
let logsByBot = { all: [] }; // lưu log riêng theo từng bot và 'all'
let pendingLogs = [];
let logFlushTimer = null;
const recentOpaqueLogSignatures = new Map();
const hiddenOpaqueLogs = new WeakSet();
let dashboardConnected = false;
let initialBotSelectionApplied = false;

// DOM Elements
const botSelector = document.getElementById('bot-selector');
const totalBotsCount = document.getElementById('total-bots-count');
const consoleOutput = document.getElementById('console-output');
const chkAutoscroll = document.getElementById('chk-autoscroll');
const chatInput = document.getElementById('chat-input');
const saveStatus = document.getElementById('save-status');
const logTargetLabel = document.getElementById('log-target-label');
const logSearch = document.getElementById('log-search');
const logCount = document.getElementById('log-count');
const logPanel = consoleOutput.closest('.mc-console-panel');
const btnExpandLogs = document.getElementById('btn-expand-logs');
const btnToggleExpandedControls = document.getElementById('btn-toggle-expanded-controls');
let logPanelPlaceholder = null;
const btnDeleteSelected = document.getElementById('btn-delete-selected');
const chestCheckForm = document.getElementById('chest-check-form');
const chestCheckFields = document.getElementById('chest-check-fields');
const chestCheckSaveStatus = document.getElementById('chest-check-save-status');
const chestCheckStart = document.getElementById('btn-start-chest-check');
const chestCheckStop = document.getElementById('btn-stop-chest-check');
const chestCheckFieldNames = ['homeCommand', 'sukerPosition', 'chestPosition'];
const chestChecksSaving = new Set();
let savedChestCheckInput = {};

// Stat DOMs
const statServer = document.getElementById('stat-server');
const statVersion = document.getElementById('stat-version');
const statBot = document.getElementById('stat-bot');
const statStatus = document.getElementById('stat-status');
const statHealth = document.getElementById('stat-health');
const statFood = document.getElementById('stat-food');
const statCoords = document.getElementById('stat-coords');
const statPing = document.getElementById('stat-ping');

// Modal Elements
const addBotModal = document.getElementById('add-bot-modal');
const btnOpenAddBot = document.getElementById('btn-open-add-bot');

// Đổi icon pixel (class px-*) bên trong một nút mà không phá cấu trúc DOM.
function setBtnIcon(button, iconClass) {
  const icon = button && button.querySelector('.btn-icon');
  if (!icon) return;
  icon.className = `btn-icon px-icon ${iconClass}`;
}

function setEyeIcon(button, iconClass) {
  const icon = button && button.querySelector('.eye-icon');
  if (!icon) return;
  icon.className = `eye-icon px-icon ${iconClass}`;
}

// Khởi tạo kết nối WebSocket
function connectWebSocket() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws`;

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log('[WS] Đã kết nối với máy chủ quản lý đa bot.');
    setDashboardConnection(true);
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      handleWsMessage(data);
    } catch (e) {
      console.error('Lỗi phân tích cú pháp WS:', e);
    }
  };

  ws.onclose = () => {
    setDashboardConnection(false);
    fetch('/api/bots').then(response => {
      if (response.status === 401) location.replace('/login');
      else {
        console.warn('[WS] Mất kết nối tới server quản lý. Thử kết nối lại sau 2 giây...');
        setTimeout(connectWebSocket, 2000);
      }
    }).catch(() => setTimeout(connectWebSocket, 3000));
  };
}

function handleWsMessage(msg) {
  switch (msg.type) {
    case 'init':
      serverConfig = msg.server;
      supportedClientVersions = msg.supportedClientVersions || [];
      defaultClientVersion = msg.defaultClientVersion || '';
      settingsConfig = msg.settings;
      bots = msg.bots || [];
      // The storage transfer controls apply to one bot. Select the first bot
      // once on startup so its toggle and save button are immediately usable.
      if (!initialBotSelectionApplied && activeBotId === 'all' && bots.length > 0) {
        activeBotId = bots[0].id;
      }
      initialBotSelectionApplied = true;
      renderBotSelector();
      setDashboardConnection(true);
      updateSelectedBotView();
      if (activeBotId !== 'all') ws.send(JSON.stringify({ type: 'get_bot_logs', botId: activeBotId }));
      break;

    case 'bot_log':
      const log = msg.payload;
      // Lưu vào danh sách all
      if (!logsByBot.all) logsByBot.all = [];
      logsByBot.all.push(log);
      if (logsByBot.all.length > 300) logsByBot.all.shift();

      // Cache only the selected bot. Other bot histories stay on the server,
      // avoiding a second full copy in the browser for every account.
      if (activeBotId === log.botId) {
        if (!logsByBot[log.botId]) logsByBot[log.botId] = [];
        logsByBot[log.botId].push(log);
        if (logsByBot[log.botId].length > 300) logsByBot[log.botId].shift();
      }

      // Nếu đang xem bot này hoặc xem 'all', render dòng log lên màn hình
      if (activeBotId === 'all' || activeBotId === log.botId) {
        appendLog(log);
      }
      break;

    case 'bot_logs_history':
      if (activeBotId === msg.botId) {
        logsByBot[msg.botId] = (msg.logs || []).slice(-300);
        consoleOutput.innerHTML = '';
        for (const log of logsByBot[msg.botId]) appendLog(log);
      }
      break;

    case 'bot_status':
      const targetBot = bots.find(b => b.id === msg.payload.botId);
      if (targetBot) {
        targetBot.status = msg.payload.status;
        targetBot.statusLabel = msg.payload.statusLabel;
        updateBotOption(targetBot);
        if (activeBotId === targetBot.id) {
          statStatus.textContent = `Trạng thái: ${targetBot.statusLabel || targetBot.status}`;
          updateBotSelectionSummary(targetBot);
          renderChestCheckStatus(targetBot);
        } else if (activeBotId === 'all') {
          const onlineCount = bots.filter(bot => bot.status === 'online').length;
          statStatus.textContent = `${onlineCount}/${bots.length} bot trực tuyến`;
          updateBotSelectionSummary();
        }
      }
      break;

    case 'bot_stats':
      const statBotObj = bots.find(b => b.id === msg.payload.botId);
      if (statBotObj) {
        statBotObj.stats = msg.payload.stats;
        if (msg.payload.skillCycleOn !== undefined) {
          statBotObj.skillCycleOn = msg.payload.skillCycleOn;
          statBotObj.skillCyclePaused = msg.payload.skillCyclePaused === true;
          if (activeBotId === statBotObj.id) renderSkillCycleState(statBotObj.skillCycleOn, statBotObj.skillCyclePaused);
        }
        if (activeBotId === statBotObj.id) {
          updateStats(statBotObj.stats);
        }
      }
      break;

    case 'bot_added':
      bots.push(msg.payload);
      renderBotSelector();
      updateSelectedBotView();
      break;

    case 'bot_skill_config': {
      const bot = bots.find(item => item.id === msg.payload.botId);
      if (bot) {
        bot.config = { ...bot.config, ...msg.payload.config };
        if (activeBotId === bot.id) populateSkillSettings(bot.config);
      }
      break;
    }

    case 'bot_deleted':
      bots = bots.filter(b => b.id !== msg.payload.botId);
      if (activeBotId === msg.payload.botId) {
        selectBot('all');
      } else {
        renderBotSelector();
        updateSelectedBotView();
      }
      break;

    case 'bot_storage_transfer_updated': {
      const bot = bots.find(item => item.id === msg.payload.botId);
      if (bot) {
        bot.config = { ...bot.config, ...msg.payload.settings };
        if (activeBotId === bot.id) renderStorageTransferPanel(bot);
      }
      break;
    }

    case 'bot_chest_check': {
      const { botId, status, message } = msg.payload;
      const bot = bots.find(item => item.id === botId);
      if (bot) {
        bot.chestCheck = { status, message };
        if (activeBotId === botId) renderChestCheckStatus(bot);
      }
      break;
    }

    case 'bot_chest_check_config': {
      const { botId, config } = msg.payload;
      const bot = bots.find(item => item.id === botId);
      if (bot) {
        bot.config = { ...bot.config, ...config };
        if (activeBotId === botId) populateChestCheckForm(bot);
      }
      break;
    }

    case 'all_update':
      if (msg.payload.config) {
        serverConfig = msg.payload.config.server;
        settingsConfig = msg.payload.config.settings;
        fetchBotsList();
      }
      break;
  }
}

async function fetchBotsList() {
  try {
    const res = await fetch('/api/bots');
    const data = await res.json();
    serverConfig = data.server;
    supportedClientVersions = data.supportedClientVersions || [];
    defaultClientVersion = data.defaultClientVersion || '';
    settingsConfig = data.settings;
    bots = data.bots;
    renderBotSelector();
    updateSelectedBotView();
  } catch (e) {
    console.error('Lỗi tải danh sách bot:', e);
  }
}

// Render danh sách chọn bot; option hiển thị tên và trạng thái hiện tại.
function renderBotSelector() {
  totalBotsCount.textContent = bots.length;
  botSelector.replaceChildren(new Option(`Tất cả bot (${bots.length})`, 'all'));
  bots.forEach(b => {
    const status = b.statusLabel || b.status || 'Chưa kết nối';
    botSelector.add(new Option(`${b.username} · ${status}`, b.id));
  });
  if (!bots.some(bot => bot.id === activeBotId)) activeBotId = 'all';
  botSelector.value = activeBotId;
  updateBotSelectionSummary();
}

function updateBotOption(bot) {
  const option = [...botSelector.options].find(item => item.value === bot.id);
  if (option) option.textContent = `${bot.username} · ${bot.statusLabel || bot.status || 'Chưa kết nối'}`;
}

function updateBotSelectionSummary(bot = bots.find(item => item.id === activeBotId)) {
  const name = document.getElementById('selected-bot-name');
  const status = document.getElementById('selected-bot-status');
  const scope = document.getElementById('bot-selection-scope');
  if (!bot) {
    const online = bots.filter(item => item.status === 'online').length;
    name.textContent = `Tất cả bot (${bots.length})`;
    status.textContent = `${online} đang trực tuyến · ${bots.length - online} ngoại tuyến/đang kết nối`;
    scope.textContent = 'Tổng quan — lệnh nhanh áp dụng cho tất cả bot';
    return;
  }
  name.textContent = bot.username;
  status.textContent = `Trạng thái: ${bot.statusLabel || bot.status || 'Chưa kết nối'}`;
  scope.textContent = 'Đang xem riêng bot này — cấu hình, số liệu và nhật ký được lọc theo bot';
}

function renderStorageTransferPanel(bot = bots.find(item => item.id === activeBotId)) {
  const enabled = document.getElementById('storage-transfer-enabled');
  const command = document.getElementById('storage-transfer-command');
  const threshold = document.getElementById('storage-transfer-threshold');
  const saveButton = document.getElementById('btn-save-storage-transfer');
  const toggleLabel = document.getElementById('storage-transfer-toggle-label');
  const target = document.getElementById('storage-transfer-target');
  const status = document.getElementById('storage-transfer-save-status');
  const selected = Boolean(bot);

  enabled.checked = selected && bot.config?.autoStorageTransfer === true;
  enabled.disabled = false;
  toggleLabel.textContent = `TỰ CHUYỂN: ${enabled.checked ? 'ĐANG BẬT' : 'ĐANG TẮT'}`;
  command.disabled = false;
  command.value = bot?.config?.storageTransferCommandTemplate || '/kho chuyen {loai_mob} {so_luong}';
  threshold.disabled = false;
  threshold.value = bot?.config?.storageTransferThresholdPercent ?? 95;
  saveButton.disabled = false;
  target.textContent = selected
    ? `Đang cấu hình cho bot: ${bot.username}`
    : bots.length
      ? `Chưa chọn bot — bấm lưu/công tắc sẽ áp dụng cho ${bots[0].username}.`
      : 'Chưa có bot để cấu hình. Thêm bot trước, sau đó lệnh và công tắc sẽ hoạt động.';
  status.className = 'mc-storage-transfer-help';
  status.textContent = selected
    ? `${enabled.checked ? 'ĐANG BẬT' : 'ĐANG TẮT'} · Tự gửi lệnh khi vượt ${threshold.value || 95}% dung lượng. Bấm LƯU LỆNH để áp dụng thay đổi.`
    : bots.length
      ? 'Các nút luôn dùng được; khi chưa chọn bot, thao tác sẽ áp dụng cho bot đầu tiên trong danh sách.'
      : 'Thêm bot trước; công tắc và nút lưu vẫn bấm được và sẽ báo trạng thái tại đây.';
}

async function saveStorageTransferSettings() {
  let bot = bots.find(item => item.id === activeBotId);
  const status = document.getElementById('storage-transfer-save-status');
  const saveButton = document.getElementById('btn-save-storage-transfer');
  const enabledControl = document.getElementById('storage-transfer-enabled');
  const commandControl = document.getElementById('storage-transfer-command');
  const thresholdControl = document.getElementById('storage-transfer-threshold');
  const requestedEnabled = enabledControl.checked;
  const requestedCommand = commandControl.value;
  document.getElementById('storage-transfer-toggle-label').textContent = `TỰ CHUYỂN: ${requestedEnabled ? 'ĐANG BẬT' : 'ĐANG TẮT'}`;
  if (!bot) {
    bot = bots[0];
    if (!bot) {
      status.className = 'mc-storage-transfer-help status-error';
      status.textContent = 'Chưa có bot để lưu. Hãy thêm bot trước.';
      return;
    }
    selectBot(bot.id);
    enabledControl.checked = requestedEnabled;
    commandControl.value = requestedCommand;
  }

  const settings = {
    autoStorageTransfer: enabledControl.checked,
    storageTransferCommandTemplate: commandControl.value.trim(),
    storageTransferThresholdPercent: Number(thresholdControl.value)
  };
  if (!Number.isInteger(settings.storageTransferThresholdPercent) || settings.storageTransferThresholdPercent < 1 || settings.storageTransferThresholdPercent > 100) {
    status.className = 'mc-storage-transfer-help status-error';
    status.textContent = 'Ngưỡng kho phải là số nguyên từ 1 đến 100%. Mặc định nên dùng 95%.';
    return;
  }
  if (settings.autoStorageTransfer && (!/^\/kho\s+chuyen(?:\s|$)/i.test(settings.storageTransferCommandTemplate) || /[\r\n]/.test(settings.storageTransferCommandTemplate))) {
    status.className = 'mc-storage-transfer-help status-error';
    status.textContent = 'Khi bật, lệnh cần bắt đầu bằng /kho chuyen và chỉ có một dòng.';
    return;
  }
  if (settings.autoStorageTransfer && /\{ig\}/i.test(settings.storageTransferCommandTemplate)) {
    status.className = 'mc-storage-transfer-help status-error';
    status.textContent = 'Không còn ô tên người nhận. Hãy nhập tên người nhận trực tiếp trong lệnh.';
    return;
  }

  saveButton.disabled = true;
  enabledControl.disabled = true;
  saveButton.classList.add('is-saving');
  setBtnIcon(saveButton, 'px-hourglass');
  document.getElementById('storage-transfer-save-label').textContent = 'ĐANG LƯU…';
  try {
    const response = await fetch(`/api/bots/${encodeURIComponent(bot.id)}/storage-transfer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Không lưu được lệnh chuyển kho.');
    bot.config = { ...bot.config, ...data.settings };
    renderStorageTransferPanel(bot);
    status.className = 'mc-storage-transfer-help status-success';
    status.textContent = `Đã lưu cho ${bot.username}. Tự chuyển ${settings.autoStorageTransfer ? `đang bật từ ${settings.storageTransferThresholdPercent}%` : 'đang tắt'}.`;
  } catch (error) {
    status.className = 'mc-storage-transfer-help status-error';
    status.textContent = `Không lưu được: ${error.message}`;
  } finally {
    saveButton.disabled = false;
    enabledControl.disabled = false;
    saveButton.classList.remove('is-saving');
    setBtnIcon(saveButton, 'px-save');
    document.getElementById('storage-transfer-save-label').textContent = 'LƯU LỆNH';
  }
}

// Chọn một bot cụ thể để quan sát và điều khiển
function readChestCheckInput() {
  return Object.fromEntries(chestCheckFieldNames.map(name => [name, chestCheckForm.elements.namedItem(name).value.trim()]));
}

function hasUnsavedChestCheckInput() {
  const current = readChestCheckInput();
  return chestCheckFieldNames.some(name => current[name] !== savedChestCheckInput[name]);
}

function populateChestCheckForm(bot) {
  const botId = bot?.id || '';
  const switchingBot = chestCheckForm.dataset.botId !== botId;
  const keepEdits = !switchingBot && hasUnsavedChestCheckInput();
  chestCheckForm.dataset.botId = botId;
  const settings = bot?.config?.chestCheck;
  savedChestCheckInput = Object.fromEntries(chestCheckFieldNames.map(name => [name, settings?.[name] || '']));
  if (!keepEdits) {
    for (const name of chestCheckFieldNames) chestCheckForm.elements.namedItem(name).value = savedChestCheckInput[name];
  }
  if (switchingBot) chestCheckSaveStatus.hidden = true;
  document.getElementById('chest-check-target').textContent = bot
    ? `Bot đang chọn: ${bot.username}`
    : 'Chọn một bot để kiểm tra.';
  renderChestCheckStatus(bot);
}

function renderChestCheckStatus(bot = bots.find(item => item.id === activeBotId)) {
  const check = bot?.chestCheck;
  const running = check?.status === 'running';
  const saving = Boolean(bot && chestChecksSaving.has(bot.id));
  const online = bot?.status === 'online';
  const saved = bot?.config?.chestCheck;
  const configured = Boolean(saved?.sukerPosition && saved?.chestPosition);
  const unsaved = Boolean(bot && hasUnsavedChestCheckInput());

  chestCheckFields.disabled = !bot || saving || running;
  chestCheckStart.disabled = !dashboardConnected || !online || running || saving || unsaved || !configured;
  chestCheckStop.disabled = !dashboardConnected || !running;
  chestCheckStart.title = unsaved
    ? 'Lưu cài đặt trước khi kiểm tra'
    : 'Kiểm tra theo cài đặt đã lưu';

  const status = document.getElementById('chest-check-status');
  status.textContent = !bot
    ? 'Chưa chọn bot.'
    : check?.message || (online
      ? (configured ? 'Chưa kiểm tra.' : 'Lưu tọa độ Suker và rương trước khi kiểm tra.')
      : 'Kết nối bot vào game trước khi kiểm tra.');
  status.classList.toggle('status-success', check?.status === 'ok');
  status.classList.toggle('status-error', check?.status === 'error');
}

async function saveChestCheckSettings(event) {
  event.preventDefault();
  const bot = bots.find(item => item.id === activeBotId);
  if (!bot || chestCheckFields.disabled) return;

  const settings = readChestCheckInput();
  chestChecksSaving.add(bot.id);
  chestCheckSaveStatus.className = 'mc-panel-sub-title';
  chestCheckSaveStatus.textContent = 'Đang lưu…';
  chestCheckSaveStatus.hidden = false;
  renderChestCheckStatus(bot);
  try {
    const response = await fetch(`/api/bots/${encodeURIComponent(bot.id)}/chest-check-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Không lưu được cài đặt.');
    const savedBot = bots.find(item => item.id === bot.id);
    if (!savedBot) return;
    savedBot.config = { ...savedBot.config, chestCheck: data.settings };
    if (activeBotId === bot.id) {
      for (const name of chestCheckFieldNames) chestCheckForm.elements.namedItem(name).value = data.settings[name];
      populateChestCheckForm(savedBot);
      chestCheckSaveStatus.classList.add('status-success');
      chestCheckSaveStatus.textContent = 'Đã lưu cài đặt.';
      chestCheckSaveStatus.hidden = false;
    }
  } catch (error) {
    if (activeBotId === bot.id) {
      chestCheckSaveStatus.classList.add('status-error');
      chestCheckSaveStatus.textContent = error.message;
      chestCheckSaveStatus.hidden = false;
    }
  } finally {
    chestChecksSaving.delete(bot.id);
    renderChestCheckStatus();
  }
}

function selectBot(botId) {
  if (logFlushTimer) clearTimeout(logFlushTimer);
  logFlushTimer = null;
  pendingLogs = [];
  for (const cachedBotId of Object.keys(logsByBot)) {
    if (cachedBotId !== 'all' && cachedBotId !== botId) delete logsByBot[cachedBotId];
  }
  activeBotId = botId;
  logSearch.value = '';
  renderBotSelector();
  updateSelectedBotView();

  // Load this bot's bounded history from the server on demand.
  if (botId !== 'all') {
    logsByBot[botId] = [];
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'get_bot_logs', botId }));
    }
  }

  // Render lại toàn bộ log của tab được chọn
  consoleOutput.innerHTML = '';
  const currentLogs = logsByBot[activeBotId] || [];
  currentLogs.forEach(l => appendLog(l));
}

// Cập nhật giao diện theo bot đang chọn
function updateSelectedBotView() {
  const credentialButton = document.getElementById('btn-view-saved-login');
  const credentialHint = document.getElementById('credential-hint');
  const loginInput = document.getElementById('cfg-login');
  loginInput.value = '';
  loginInput.type = 'password';
  loginInput.placeholder = 'Nhập lệnh mới hoặc tải mật khẩu đã lưu';
  const loginEye = document.querySelector("button[onclick*=\"cfg-login\"]");
  if (loginEye) {
    loginEye.classList.remove('active');
    loginEye.title = 'Ẩn/Hiện mật khẩu';
    setEyeIcon(loginEye, 'px-eye');
  }
  credentialButton.hidden = activeBotId === 'all';
  credentialButton.dataset.botId = activeBotId;
  credentialButton.dataset.loaded = '';
  credentialButton.textContent = 'Xem mật khẩu đã lưu của bot này';
  credentialHint.textContent = activeBotId === 'all'
    ? 'Chọn một bot để xem thông tin đăng nhập riêng.'
    : 'Mật khẩu chỉ tải khi bạn bấm nút; mặc định không hiển thị trong giao diện.';
  updateControlLabels();
  const selectedBot = bots.find(bot => bot.id === activeBotId);
  updateBotSelectionSummary(selectedBot);
  renderStorageTransferPanel(selectedBot);
  populateChestCheckForm(selectedBot);
  const actionTarget = document.getElementById('quick-action-target');
  actionTarget.textContent = selectedBot ? `Đối tượng: ${selectedBot.username}` : 'Đối tượng: tất cả bot';
  const slotButton = document.getElementById('btn-slot-selected');
  if (slotButton) {
    const slot = selectedBot?.config?.holdHotbarSlot;
    slotButton.title = selectedBot ? `Chọn ô số ${slot || 5} trên hotbar` : 'Mỗi bot sẽ chọn ô hotbar đã cấu hình riêng';
    slotButton.lastChild.textContent = selectedBot ? ` Chọn ô ${slot || 5}` : ' Chọn ô đã lưu';
  }
  btnDeleteSelected.hidden = activeBotId === 'all';
  btnDeleteSelected.disabled = !selectedBot || !dashboardConnected;
  btnDeleteSelected.title = selectedBot
    ? `Xóa bot ${selectedBot.username} và ngắt kết nối`
    : 'Chọn một bot riêng để xóa';
  populateFarmRecoverySettings();
  populateSkillSettings(selectedBot?.config);
  renderSkillCycleState(Boolean(selectedBot?.skillCycleOn), selectedBot?.skillCyclePaused === true);
  if (serverConfig) {
    statServer.textContent = `${serverConfig.host}:${serverConfig.port || 25565}`;
    statVersion.textContent = `Phiên bản máy chủ: ${serverConfig.version || '26.3'}`;
  }

  if (activeBotId === 'all') {
    logTargetLabel.textContent = 'Tất cả Bot';
    statBot.textContent = `Tất cả (${bots.length} tài khoản)`;
    const onlineCount = bots.filter(bot => bot.status === 'online').length;
    statStatus.textContent = `${onlineCount}/${bots.length} bot trực tuyến`;
    statHealth.textContent = '-- / 20';
    statFood.textContent = 'Đói: -- / 20';
    statCoords.textContent = 'X: --, Y: --, Z: --';
    statPing.textContent = 'Độ trễ: -- ms';

    // Chế độ tổng quan không được hiển thị nhầm cấu hình riêng của bot đầu tiên.
    populateSettingsForm({});
  } else {
    const curBot = bots.find(b => b.id === activeBotId);
    if (curBot) {
      logTargetLabel.textContent = curBot.username;
      statBot.textContent = curBot.username;
      statStatus.textContent = `Trạng thái: ${curBot.statusLabel || curBot.status}`;
      statHealth.textContent = '-- / 20';
      statFood.textContent = 'Đói: -- / 20';
      statCoords.textContent = 'X: --, Y: --, Z: --';
      statPing.textContent = 'Độ trễ: -- ms';
      if (curBot.stats) {
        updateStats(curBot.stats);
      }
      populateSettingsForm(curBot.config);
    }
  }
}

// Nạp mô hình kỹ năng đã lưu riêng của bot đang chọn vào thanh skill.
// Bot chưa có cấu hình riêng thì dùng mặc định: tất cả các ô bật, mỗi ô 5 giây.
function populateSkillSettings(cfg) {
  const statusEl = document.getElementById('skill-save-status');
  if (statusEl) {
    statusEl.textContent = '';
    statusEl.className = 'mc-skill-save-status';
  }
  const slots = Array.isArray(cfg?.skillSlots) ? cfg.skillSlots : null;
  for (let i = 1; i <= 4; i++) {
    const cb = document.getElementById('cfg-skill-' + i);
    const secEl = document.getElementById(`cfg-skill-${i}-sec`);
    if (!cb) continue;
    const saved = slots ? slots.find(s => Number(s.slot) === i) : null;
    cb.checked = slots ? Boolean(saved) : true;
    if (secEl) secEl.value = saved ? Math.max(1, Math.min(600, Number(saved.seconds) || 5)) : 5;
  }
}

// Thu thập các ô kỹ năng đang tích kèm số giây từ thanh skill.
function collectSkillSlots() {
  const slots = [];
  for (let i = 1; i <= 4; i++) {
    const cb = document.getElementById('cfg-skill-' + i);
    if (cb && cb.checked) {
      const secEl = document.getElementById(`cfg-skill-${i}-sec`);
      const sec = Math.max(1, Math.min(600, parseInt(secEl?.value, 10) || 5));
      if (secEl) secEl.value = sec;
      slots.push({ slot: i, seconds: sec });
    }
  }
  return slots;
}

const formatSkillList = slots => slots.map(s => `${s.slot}(${s.seconds}s)`).join(' → ');

// Lưu mô hình kỹ năng (các ô + số giây) riêng cho bot đang chọn mà không
// cần bật chu kỳ; cấu hình được dùng lại khi bot kết nối lại hoặc restart.
async function saveSkillSettings() {
  const statusEl = document.getElementById('skill-save-status');
  const button = document.getElementById('btn-save-skill');
  const setSaveStatus = (className, text) => {
    if (!statusEl) return;
    statusEl.className = `mc-skill-save-status ${className}`;
    statusEl.textContent = text;
  };

  const selectedBot = bots.find(bot => bot.id === activeBotId);
  if (!selectedBot) {
    setSaveStatus('status-error', 'Chọn một bot cụ thể để lưu kỹ năng riêng — chế độ Tất cả không có cấu hình riêng.');
    return;
  }
  const slots = collectSkillSlots();
  if (!slots.length) {
    setSaveStatus('status-error', 'Hãy tích ít nhất một ô kỹ năng trước khi lưu.');
    return;
  }

  button.disabled = true;
  setBtnIcon(button, 'px-hourglass');
  document.getElementById('save-skill-label').textContent = 'ĐANG LƯU…';
  try {
    const response = await fetch(`/api/bots/${encodeURIComponent(selectedBot.id)}/skill-config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillSlots: slots })
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Không lưu được cấu hình kỹ năng.');
    selectedBot.config = { ...selectedBot.config, ...data.config };
    setSaveStatus('status-success', `Đã lưu cho ${selectedBot.username}: ${formatSkillList(slots)} → lặp lại.`);
  } catch (error) {
    setSaveStatus('status-error', `Không lưu được: ${error.message}`);
  } finally {
    button.disabled = false;
    setBtnIcon(button, 'px-save');
    document.getElementById('save-skill-label').textContent = 'LƯU KỸ NĂNG';
  }
}

function updateControlLabels() {
  const selectedBot = bots.find(bot => bot.id === activeBotId);
  const labels = selectedBot
    ? ['CHẠY BOT', 'KHỞI ĐỘNG LẠI BOT', 'DỪNG BOT']
    : ['CHẠY TẤT CẢ', 'KHỞI ĐỘNG LẠI TẤT CẢ', 'DỪNG TẤT CẢ'];
  const scope = selectedBot ? `bot ${selectedBot.username}` : 'tất cả bot';
  ['btn-start-all', 'btn-restart-all', 'btn-stop-all'].forEach((id, index) => {
    const button = document.getElementById(id);
    button.querySelector('.action-label').textContent = labels[index];
    button.title = `${labels[index]} — ${scope}`;
    button.setAttribute('aria-label', `${labels[index]} (${scope})`);
    button.disabled = !dashboardConnected || bots.length === 0;
  });
}

function setDashboardConnection(connected) {
  dashboardConnected = connected;
  renderChestCheckStatus();
  const indicator = document.getElementById('dashboard-connection');
  const label = document.getElementById('dashboard-connection-label');
  indicator.classList.toggle('connected', connected);
  label.textContent = connected ? 'Bảng điều khiển trực tuyến' : 'Đang kết nối lại';
  btnDeleteSelected.disabled = activeBotId === 'all' || !connected;
  updateControlLabels();
}

function updateStats(stats) {
  if (!stats) return;
  if (stats.health !== undefined) statHealth.textContent = `${stats.health} / 20`;
  if (stats.food !== undefined) statFood.textContent = `Đói: ${stats.food} / 20`;
  if (stats.coords) statCoords.textContent = stats.coords;
  if (stats.ping !== undefined) statPing.textContent = `Độ trễ: ${stats.ping} ms`;
}

// Điền cấu hình vào Form bên phải
function populateSettingsForm(cfg) {
  if (!cfg) return;
  if (serverConfig) {
    document.getElementById('cfg-host').value = serverConfig.host || 'khyxlab.top';
    document.getElementById('cfg-port').value = serverConfig.port || 25565;
    const versionSelect = document.getElementById('cfg-client-version');
    const selectedVersion = serverConfig.clientVersion || '';
    const defaultLabel = defaultClientVersion ? `Mặc định (${defaultClientVersion})` : 'Mặc định';
    versionSelect.replaceChildren(
      new Option(defaultLabel, ''),
      ...supportedClientVersions.map(version => new Option(version, version))
    );
    if (selectedVersion && !supportedClientVersions.includes(selectedVersion)) {
      versionSelect.add(new Option(`${selectedVersion} (đang lưu)`, selectedVersion));
    }
    versionSelect.value = selectedVersion;
  }
  document.getElementById('cfg-username').value = cfg.username || '';
  document.getElementById('cfg-auth').value = cfg.auth || 'offline';
  const loginInput = document.getElementById('cfg-login');
  loginInput.value = '';
  loginInput.placeholder = cfg.loginConfigured
    ? 'Đã lưu riêng an toàn — nhập để thay đổi'
    : 'Nhập lệnh đăng nhập nếu server yêu cầu';
  document.getElementById('cfg-home').value = cfg.homeCommand || '/home';
  document.getElementById('cfg-sit').value = cfg.sitCommand || '/sit';
  document.getElementById('cfg-slot').value = cfg.holdHotbarSlot || 5;
}

function populateFarmRecoverySettings() {
  const settings = settingsConfig || {};
  document.getElementById('cfg-auto-farm-recovery').checked = settings.autoFarmRecovery !== false;
  document.getElementById('cfg-position-check-interval').value = Math.max(5, Math.round((Number(settings.positionCheckIntervalMs) || 10000) / 1000));
  document.getElementById('cfg-farm-drift-distance').value = Math.max(2, Number(settings.farmDriftDistance) || 6);
  const hubKeywords = Array.isArray(settings.hubServerKeywords)
    ? settings.hubServerKeywords.join(', ')
    : (settings.hubServerKeywords || 'hub, lobby, sảnh');
  document.getElementById('cfg-hub-keywords').value = hubKeywords;
  document.getElementById('cfg-same-player-kill-limit').value = Math.max(1, Math.min(3, Number(settings.samePlayerKillLimit) || 3));
  updateRecoverySettingControls();
}

function updateRecoverySettingControls() {
  const disabled = !document.getElementById('cfg-auto-farm-recovery').checked;
  document.getElementById('cfg-position-check-interval').disabled = disabled;
  document.getElementById('cfg-farm-drift-distance').disabled = disabled;
  document.getElementById('cfg-hub-keywords').disabled = disabled;
}

// Chuyển đổi mã màu Minecraft (§0 - §f) và ANSI thành các thẻ span HTML an toàn
function parseMinecraftColorCodes(rawText) {
  if (!rawText) return document.createTextNode('');

  const container = document.createElement('span');
  
  // Thay thế các mã ANSI phổ biến sang Minecraft §
  let text = String(rawText)
    .replace(/\u001b\[0m/g, '§r')
    .replace(/\u001b\[1m/g, '§l')
    .replace(/\u001b\[3m/g, '§o')
    .replace(/\u001b\[4m/g, '§n')
    .replace(/\u001b\[30m/g, '§0')
    .replace(/\u001b\[31m/g, '§c')
    .replace(/\u001b\[32m/g, '§a')
    .replace(/\u001b\[33m/g, '§e')
    .replace(/\u001b\[34m/g, '§9')
    .replace(/\u001b\[35m/g, '§d')
    .replace(/\u001b\[36m/g, '§b')
    .replace(/\u001b\[37m/g, '§f')
    .replace(/\u001b\[90m/g, '§8')
    .replace(/\u001b\[91m/g, '§c')
    .replace(/\u001b\[92m/g, '§a')
    .replace(/\u001b\[93m/g, '§e')
    .replace(/\u001b\[94m/g, '§9')
    .replace(/\u001b\[95m/g, '§d')
    .replace(/\u001b\[96m/g, '§b')
    .replace(/\u001b\[97m/g, '§f')
    .replace(/\u001b\[[0-9;]*m/g, ''); // Dọn dẹp ANSI còn sót

  // Nếu không có mã màu § thì trả về span thông thường
  if (!text.includes('§')) {
    container.textContent = text;
    return container;
  }

  // Tách và dựng chuỗi theo định dạng Minecraft
  const regex = /§(?:#([0-9a-f]{6})|([0-9a-fk-or]))/gi;
  let currentColor = null;
  let isBold = false;
  let isItalic = false;
  let isUnderline = false;
  let isStrikethrough = false;

  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    const chunk = text.substring(lastIndex, match.index);
    if (chunk) {
      const span = document.createElement('span');
      span.textContent = chunk;
      if (currentColor) {
        if (currentColor.startsWith('#')) span.style.color = currentColor;
        else span.classList.add(`mc-c-${currentColor}`);
      }
      if (isBold) span.classList.add('mc-bold');
      if (isItalic) span.classList.add('mc-italic');
      if (isUnderline) span.classList.add('mc-underline');
      if (isStrikethrough) span.classList.add('mc-strikethrough');
      container.appendChild(span);
    }

    if (match[1]) {
      currentColor = `#${match[1].toLowerCase()}`;
      isBold = false;
      isItalic = false;
      isUnderline = false;
      isStrikethrough = false;
    } else {
      const code = match[2].toLowerCase();
      if (/[0-9a-f]/.test(code)) {
      currentColor = code;
      // Đổi màu trong Minecraft sẽ tự động reset kiểu chữ
      isBold = false;
      isItalic = false;
      isUnderline = false;
      isStrikethrough = false;
      } else if (code === 'l') {
      isBold = true;
      } else if (code === 'o') {
      isItalic = true;
      } else if (code === 'n') {
      isUnderline = true;
      } else if (code === 'm') {
      isStrikethrough = true;
      } else if (code === 'r') {
      currentColor = null;
      isBold = false;
      isItalic = false;
      isUnderline = false;
      isStrikethrough = false;
      }
    }

    lastIndex = regex.lastIndex;
  }

  // Đoạn còn lại cuối cùng
  const remaining = text.substring(lastIndex);
  if (remaining) {
    const span = document.createElement('span');
    span.textContent = remaining;
    if (currentColor) {
      if (currentColor.startsWith('#')) span.style.color = currentColor;
      else span.classList.add(`mc-c-${currentColor}`);
    }
    if (isBold) span.classList.add('mc-bold');
    if (isItalic) span.classList.add('mc-italic');
    if (isUnderline) span.classList.add('mc-underline');
    if (isStrikethrough) span.classList.add('mc-strikethrough');
    container.appendChild(span);
  }

  return container;
}

// Thêm dòng log vào màn hình Console
function appendLog(log) {
  const entry = document.createElement('div');
  entry.className = 'log-entry';

  const timeSpan = document.createElement('span');
  timeSpan.className = 'log-time';
  timeSpan.textContent = `[${log.time || new Date().toLocaleTimeString()}] `;

  const botSpan = document.createElement('span');
  botSpan.className = 'log-bot';
  botSpan.textContent = `[${log.botName || 'Bot'}] `;

  const tagSpan = document.createElement('span');
  tagSpan.className = 'log-tag';
  tagSpan.textContent = log.tag ? `[${log.tag}] ` : '';

  if (log.tag) {
    const t = log.tag.toUpperCase();
    if (t.includes('CHAT') || t.includes('SERVER')) tagSpan.className += ' log-tag-chat';
    else if (t.includes('KẾT NỐI') || t.includes('RECONNECT')) tagSpan.className += ' log-tag-conn';
    else if (t.includes('CẢNH BÁO') || t.includes('TỰ ĐỘNG')) tagSpan.className += ' log-tag-warn';
    else if (t.includes('LỖI') || t.includes('BỊ KICK')) tagSpan.className += ' log-tag-error';
    else if (t.includes('BƯỚC') || t.includes('QUY TRÌNH') || t.includes('HOÀN TẤT')) tagSpan.className += ' log-tag-seq';
  }

  // Parse toàn bộ màu sắc Minecraft § và ANSI
  const contentSpan = parseMinecraftColorCodes(log.text || '');
  if (log.color && !String(log.text).includes('§')) {
    contentSpan.style.color = log.color;
  }

  entry.appendChild(timeSpan);
  entry.appendChild(botSpan);
  entry.appendChild(tagSpan);
  entry.appendChild(contentSpan);

  const cleanText = String(log.text || '').replace(/§(?:#[0-9a-f]{6}|[0-9a-fk-or])/gi, '');
  const opaqueSignature = getOpaqueGlyphSignature(log);
  entry._logData = log;
  entry.dataset.opaqueGlyphSpam = String(trackOpaqueLogSignature(opaqueSignature, log));

  const detailText = (log.hoverDetails || []).map(detail => `${detail.action || 'detail'} ${detail.text || ''}`).join(' ');
  entry.dataset.searchText = `${log.time || ''} ${log.botName || ''} ${log.tag || ''} ${cleanText} ${detailText}`.toLocaleLowerCase();
  if (Array.isArray(log.hoverDetails) && log.hoverDetails.length) {
    const hoverDetails = document.createElement('details');
    hoverDetails.className = 'log-hover-details';
    const summary = document.createElement('summary');
    summary.textContent = `Chi tiết hover / vật phẩm (${log.hoverDetails.length})`;
    hoverDetails.appendChild(summary);
    for (const detail of log.hoverDetails) {
      const block = document.createElement('div');
      block.className = 'log-hover-block';
      const label = document.createElement('strong');
      label.textContent = detail.action === 'show_item' ? 'Vật phẩm / MythicItem' : `Chi tiết ${detail.action || 'hover'}`;
      const text = document.createElement('pre');
      text.textContent = detail.text || '';
      block.append(label, text);
      hoverDetails.appendChild(block);
    }
    entry.appendChild(hoverDetails);
  }

  pendingLogs.push(entry);
  if (!logFlushTimer) logFlushTimer = setTimeout(flushLogs, 50);
}

function getOpaqueGlyphSignature(log) {
  if (String(log?.tag || '').toUpperCase() !== 'SERVER') return '';
  const text = String(log.text || '').replace(/§(?:#[0-9a-f]{6}|[0-9a-fk-or])/gi, '');
  // Keep meaningful server notices visible, including storage and farm rewards.
  if (/(?:\bkho\b|\bcất\b|nhận\s+(?:được|tiền|xu|coin)|\b(?:farm|quái|tiền|thưởng|coin|xu|money)\b|[$€₫])/iu.test(text)) return '';
  const characters = Array.from(text).filter(character => !/\s/u.test(character));
  if (characters.length < 4 || /[A-Za-zÀ-ɏ]{3,}/u.test(text)) return '';
  const isOpaqueGlyph = character => {
    const codePoint = character.codePointAt(0);
    return (codePoint >= 0xe000 && codePoint <= 0xf8ff) ||
      (codePoint >= 0xf0000 && codePoint <= 0xffffd) ||
      (codePoint >= 0x100000 && codePoint <= 0x10fffd) ||
      codePoint === 0xfffd || codePoint === 0xfffc ||
      (codePoint >= 0x25a0 && codePoint <= 0x25ff) ||
      (codePoint >= 0x2580 && codePoint <= 0x259f);
  };
  const opaqueCount = characters.filter(isOpaqueGlyph).length;
  if (opaqueCount < 3 || opaqueCount / characters.length < 0.3) return '';
  return characters.map(character => isOpaqueGlyph(character) ? '¤' : /[0-9]/.test(character) ? '#' : character).join('');
}

function trackOpaqueLogSignature(signature, log) {
  if (!signature) return false;
  const now = Date.now();
  const recent = (recentOpaqueLogSignatures.get(signature) || []).filter(item => now - item.time < 15000);
  recent.push({ time: now, log });
  recentOpaqueLogSignatures.set(signature, recent);
  if (recent.length < 4) return hiddenOpaqueLogs.has(log);
  for (const item of recent) hiddenOpaqueLogs.add(item.log);
  for (const entry of [...pendingLogs, ...consoleOutput.querySelectorAll('.log-entry')]) {
    if (hiddenOpaqueLogs.has(entry._logData)) entry.dataset.opaqueGlyphSpam = 'true';
  }
  return true;
}

function flushLogs() {
  logFlushTimer = null;
  if (!pendingLogs.length) return;
  const stickToBottom = chkAutoscroll.checked && consoleOutput.scrollHeight - consoleOutput.scrollTop - consoleOutput.clientHeight < 80;
  const fragment = document.createDocumentFragment();
  for (const entry of pendingLogs) fragment.appendChild(entry);
  pendingLogs = [];
  consoleOutput.appendChild(fragment);
  while (consoleOutput.childNodes.length > 400) consoleOutput.removeChild(consoleOutput.firstChild);
  applyLogSearch();
  if (stickToBottom) consoleOutput.scrollTop = consoleOutput.scrollHeight;
}

function applyLogSearch() {
  const query = logSearch.value.trim().toLocaleLowerCase();
  const entries = consoleOutput.querySelectorAll('.log-entry');
  let visible = 0;
  for (const entry of entries) {
    const matchesSearch = !query || (entry.dataset.searchText || entry.textContent.toLocaleLowerCase()).includes(query);
    const isOpaqueSpam = entry.dataset.opaqueGlyphSpam === 'true';
    entry.hidden = !matchesSearch || isOpaqueSpam;
    if (matchesSearch && !isOpaqueSpam) visible += 1;
  }
  logCount.textContent = visible === entries.length ? `${entries.length} dòng` : `${visible} / ${entries.length} dòng`;
}

function setLogsExpanded(expanded) {
  const isExpanded = logPanel.classList.contains('log-expanded');
  if (expanded === isExpanded) return;

  if (expanded) {
    // Move the panel out of the workspace grid so ancestor overflow/stacking
    // rules cannot clip the expanded journal.
    logPanelPlaceholder = document.createElement('div');
    logPanelPlaceholder.className = 'log-panel-placeholder';
    logPanelPlaceholder.setAttribute('aria-hidden', 'true');
    logPanelPlaceholder.style.height = `${logPanel.getBoundingClientRect().height}px`;
    logPanel.parentNode.insertBefore(logPanelPlaceholder, logPanel);
    document.body.appendChild(logPanel);
  } else if (logPanelPlaceholder?.parentNode) {
    logPanelPlaceholder.parentNode.replaceChild(logPanel, logPanelPlaceholder);
    logPanelPlaceholder = null;
  }

  logPanel.classList.toggle('log-expanded', expanded);
  logPanel.classList.remove('controls-collapsed');
  logPanel.querySelector('.mc-toolbar').hidden = false;
  logPanel.querySelector('.mc-skill-bar').hidden = false;
  document.body.classList.toggle('log-view-open', expanded);
  btnToggleExpandedControls.hidden = !expanded;
  btnToggleExpandedControls.setAttribute('aria-expanded', 'true');
  btnToggleExpandedControls.setAttribute('aria-label', 'Ẩn các nút phía dưới');
  btnToggleExpandedControls.title = 'Ẩn các nút phía dưới';
  document.getElementById('expanded-controls-label').textContent = 'Ẩn nút';
  btnExpandLogs.setAttribute('aria-pressed', String(expanded));
  btnExpandLogs.title = expanded ? 'Thu nhỏ nhật ký' : 'Phóng to nhật ký';
  document.getElementById('expand-log-label').textContent = expanded ? 'Thu nhỏ' : 'Phóng to';
}

function toggleExpandedControls() {
  if (!logPanel.classList.contains('log-expanded')) return;
  const collapsed = logPanel.classList.toggle('controls-collapsed');
  logPanel.querySelector('.mc-toolbar').hidden = collapsed;
  logPanel.querySelector('.mc-skill-bar').hidden = false;
  const visible = !collapsed;
  btnToggleExpandedControls.setAttribute('aria-expanded', String(visible));
  btnToggleExpandedControls.setAttribute('aria-label', visible ? 'Ẩn các nút phía dưới' : 'Hiện các nút phía dưới');
  btnToggleExpandedControls.title = visible ? 'Ẩn các nút phía dưới' : 'Hiện các nút phía dưới';
  document.getElementById('expanded-controls-label').textContent = visible ? 'Ẩn nút' : 'Hiện nút';
}

async function showSavedBotLogin() {
  if (activeBotId === 'all') return;
  const input = document.getElementById('cfg-login');
  const hint = document.getElementById('credential-hint');
  const button = document.getElementById('btn-view-saved-login');
  button.disabled = true;
  try {
    const response = await fetch(`/api/bots/${encodeURIComponent(activeBotId)}/credential`, { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Không tải được thông tin bot.');
    if (activeBotId !== button.dataset.botId) return;
    input.value = data.loginCommand || '';
    input.type = 'text';
    hint.textContent = data.loginCommand ? `Tên bot: ${data.username} • Lệnh đăng nhập đã lưu` : `Tên bot: ${data.username} • Bot chưa lưu lệnh /login.`;
    button.textContent = 'Ẩn mật khẩu đã tải';
    button.dataset.loaded = 'true';
  } catch (error) {
    hint.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function hideSavedBotLogin() {
  const input = document.getElementById('cfg-login');
  const button = document.getElementById('btn-view-saved-login');
  input.value = '';
  input.type = 'password';
  button.textContent = 'Xem mật khẩu đã lưu của bot này';
  button.dataset.loaded = '';
  const hint = document.getElementById('credential-hint');
  hint.textContent = 'Mật khẩu chỉ tải khi bạn bấm nút; mặc định không hiển thị trong giao diện.';
}

// Xuất file nhật ký
function downloadCurrentLogs() {
  const currentLogs = (logsByBot[activeBotId] || []).filter(log => !hiddenOpaqueLogs.has(log));
  if (currentLogs.length === 0) {
    alert('Không có dòng nhật ký đang hiển thị để xuất!');
    return;
  }

  const headerLines = [
    '# ============================================================',
    '# NHẬT KÝ HOẠT ĐỘNG: Mr.Dinh and the bots',
    '# Tác Giả: Lê Như Đỉnh',
    `# Bot: ${activeBotId} | Thời gian xuất: ${new Date().toLocaleString('vi-VN')}`,
    '# ============================================================',
    ''
  ];

  const lines = currentLogs.map(l => {
    const cleanText = (l.text || '').replace(/§(?:#[0-9a-f]{6}|[0-9a-fk-or])/gi, '');
    const details = (l.hoverDetails || []).map(item => `\n  [${item.action || 'hover'}] ${item.text || ''}`).join('');
    return `[${l.time || ''}] [${l.botName || 'Bot'}] [${l.tag || 'INFO'}] ${cleanText}${details}`;
  });

  const fullContent = headerLines.concat(lines).join('\n');
  const blob = new Blob([fullContent], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `MrDinh_and_the_bots_${activeBotId}_${Date.now()}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Gửi lệnh điều khiển cho Bot đang chọn (hoặc tất cả)
function sendSelectedBotCommand(cmd, value) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    alert('Chưa kết nối tới máy chủ quản lý!');
    return false;
  }
  if (activeBotId === 'all' && bots.length === 0) {
    alert('Chưa có bot nào trong danh sách. Hãy thêm bot trước.');
    return false;
  }
  const payload = { type: 'command', botId: activeBotId, command: cmd };
  if (value !== undefined) payload.value = value;
  ws.send(JSON.stringify(payload));
  return true;
}

// Bật/tắt chu kỳ dùng kỹ năng. Trạng thái thật do server quyết định và
// được đồng bộ lại qua bot_stats để nút không bị lệch khi server tự dừng.
function renderSkillCycleState(on, paused = false) {
  const label = document.getElementById('skill-cycle-label');
  const button = document.getElementById('btn-skill-cycle');
  if (label) label.textContent = on ? (paused ? 'CHU KỲ TẠM DỪNG' : 'TẮT CHU KỲ') : 'BẬT CHU KỲ';
  if (button) {
    button.classList.toggle('active', Boolean(on));
    button.title = on
      ? (paused
        ? 'Chu kỳ đang tạm dừng (đang ở Hub hoặc chạy chuỗi phục hồi); tự chạy lại khi bot về cụm RPG'
        : 'Nhấn để tắt chu kỳ kỹ năng đã lưu riêng cho bot này')
      : 'Bật chu kỳ tự động dùng các kỹ năng đã tích; cấu hình lưu riêng cho từng bot';
  }
}

function toggleSkillCycle() {
  const selectedBot = bots.find(bot => bot.id === activeBotId);
  const isOn = Boolean(selectedBot?.skillCycleOn);
  if (isOn) {
    if (sendSelectedBotCommand('skill_off')) {
      if (selectedBot) selectedBot.skillCycleOn = false;
      renderSkillCycleState(false);
    }
    return;
  }
  // Thu thập các ô kỹ năng được tích (chỉ định) kèm thời gian riêng của từng ô.
  const slots = collectSkillSlots();
  if (!slots.length) {
    alert('Hãy tích ít nhất một ô kỹ năng trước khi bật chu kỳ.');
    return;
  }
  if (sendSelectedBotCommand('skill', { slots })) {
    if (selectedBot) {
      selectedBot.skillCycleOn = true;
      selectedBot.skillCyclePaused = false;
      selectedBot.config = { ...selectedBot.config, skillCycleEnabled: true, skillSlots: slots };
    }
    renderSkillCycleState(true);
  }
}

function handleSendChat(e) {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  if (sendSelectedBotCommand(text)) chatInput.value = '';
}

// Lưu cấu hình
async function handleSaveSettings(e) {
  e.preventDefault();
  saveStatus.className = 'mc-save-status';
  saveStatus.textContent = 'Đang lưu cấu hình...';

  const nextServerConfig = {
    ...serverConfig,
    host: document.getElementById('cfg-host').value.trim(),
    port: parseInt(document.getElementById('cfg-port').value, 10) || 25565,
    clientVersion: document.getElementById('cfg-client-version').value
  };

  // Cập nhật bot đang chọn nếu không phải 'all'
  if (activeBotId !== 'all') {
    const curBot = bots.find(b => b.id === activeBotId);
    if (curBot && curBot.config) {
      curBot.config.username = document.getElementById('cfg-username').value.trim();
      curBot.config.auth = document.getElementById('cfg-auth').value;
      curBot.config.loginCommand = document.getElementById('cfg-login').value.trim();
      curBot.config.homeCommand = document.getElementById('cfg-home').value.trim();
      curBot.config.sitCommand = document.getElementById('cfg-sit').value.trim();
      curBot.config.holdHotbarSlot = parseInt(document.getElementById('cfg-slot').value, 10) || 5;
      // Mô hình kỹ năng lưu riêng cho từng bot.
      curBot.config.skillSlots = collectSkillSlots();
    }
  }

  settingsConfig = {
    ...(settingsConfig || {}),
    autoFarmRecovery: document.getElementById('cfg-auto-farm-recovery').checked,
    positionCheckIntervalMs: Math.min(300, Math.max(5, Number(document.getElementById('cfg-position-check-interval').value) || 10)) * 1000,
    farmDriftDistance: Math.min(64, Math.max(2, Number(document.getElementById('cfg-farm-drift-distance').value) || 6)),
    hubServerKeywords: document.getElementById('cfg-hub-keywords').value
      .split(',').map(keyword => keyword.trim()).filter(Boolean),
    samePlayerKillLimit: Math.max(1, Math.min(3, Number(document.getElementById('cfg-same-player-kill-limit').value) || 3))
  };

  const fullPayload = {
    server: nextServerConfig,
    settings: settingsConfig || { delayBetweenBotsMs: 4000, autoReconnect: true },
    bots: bots.map(b => b.config)
  };

  try {
    const res = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fullPayload)
    });
    const data = await res.json();
    if (res.ok && data.success) {
      saveStatus.className = 'mc-save-status status-success';
      saveStatus.textContent = 'Đã lưu. Bot đang chạy sẽ kết nối lại theo cấu hình mới.';
      setTimeout(() => { saveStatus.textContent = ''; }, 3000);
      fetchBotsList();
    } else throw new Error(data.error || 'Không thể lưu cấu hình.');
  } catch (err) {
    saveStatus.className = 'mc-save-status status-error';
    saveStatus.textContent = `Lỗi: ${err.message}`;
  }
}

// Xử lý Thêm Bot Mới
function openAddBotModal() {
  addBotModal.classList.remove('hidden');
  const status = document.getElementById('add-bot-status');
  status.textContent = '';
  status.className = 'mc-save-status';
  document.getElementById('new-username').focus();
}

function closeAddBotModal() {
  addBotModal.classList.add('hidden');
  btnOpenAddBot.focus();
}

async function handleAddBot(e) {
  e.preventDefault();
  const username = document.getElementById('new-username').value.trim();
  const loginCommand = document.getElementById('new-login').value.trim();
  const homeCommand = document.getElementById('new-home').value.trim();
  const sitCommand = document.getElementById('new-sit').value.trim();

  if (!username) return;

  const submitButton = e.currentTarget.querySelector('[type="submit"]');
  const addStatus = document.getElementById('add-bot-status');
  submitButton.disabled = true;
  addStatus.className = 'mc-save-status';
  addStatus.textContent = 'Đang thêm bot và bắt đầu kết nối...';
  try {
    const res = await fetch('/api/bots/add', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, loginCommand, homeCommand, sitCommand })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      closeAddBotModal();
      document.getElementById('add-bot-form').reset();
      fetchBotsList();
    } else throw new Error(data.error || 'Không thể thêm bot.');
  } catch (err) {
    addStatus.className = 'mc-save-status status-error';
    addStatus.textContent = `Không thể thêm bot: ${err.message}`;
  } finally {
    submitButton.disabled = false;
  }
}

// Xử lý Xóa Bot Đang Chọn
async function handleDeleteSelectedBot() {
  if (activeBotId === 'all') return;
  const botId = activeBotId;
  const curBot = bots.find(b => b.id === botId);
  if (!curBot) return;
  const name = curBot.username;

  if (!confirm(`Bạn có chắc chắn muốn xóa bot "${name}" không?`)) return;

  btnDeleteSelected.disabled = true;
  try {
    const res = await fetch('/api/bots/delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ botId })
    });
    const data = await res.json();
    if (res.ok && data.success) {
      bots = bots.filter(bot => bot.id !== botId);
      selectBot('all');
      void fetchBotsList();
      saveStatus.className = 'mc-save-status status-success';
      saveStatus.textContent = `Đã xóa bot ${name} và gỡ cấu hình riêng.`;
    } else throw new Error(data.error || 'Không thể xóa bot.');
  } catch (err) {
    saveStatus.className = 'mc-save-status status-error';
    saveStatus.textContent = `Không thể xóa bot: ${err.message}`;
  } finally {
    btnDeleteSelected.disabled = activeBotId === 'all' || !dashboardConnected;
  }
}

// Các nút điều khiển Toàn Thể
document.getElementById('btn-start-all').addEventListener('click', () => {
  sendSelectedBotCommand('start');
});

document.getElementById('btn-stop-all').addEventListener('click', () => {
  if (activeBotId === 'all' && !confirm('Dừng kết nối của tất cả bot?')) return;
  sendSelectedBotCommand('stop');
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  try { await fetch('/api/logout', { method: 'POST' }); } finally { location.replace('/login'); }
});

document.getElementById('btn-restart-all').addEventListener('click', () => {
  const selectedBot = bots.find(bot => bot.id === activeBotId);
  if (!confirm(selectedBot ? `Khởi động lại bot ${selectedBot.username}?` : 'Khởi động lại tất cả bot?')) return;
  sendSelectedBotCommand('restart');
});

btnOpenAddBot.addEventListener('click', openAddBotModal);
document.getElementById('btn-view-saved-login').addEventListener('click', event => {
  const button = event.currentTarget;
  if (button.dataset.loaded === 'true') hideSavedBotLogin();
  else showSavedBotLogin();
});

document.getElementById('btn-clear-logs').addEventListener('click', () => {
  if (logFlushTimer) clearTimeout(logFlushTimer);
  logFlushTimer = null;
  pendingLogs = [];
  consoleOutput.innerHTML = '';
  if (logsByBot[activeBotId]) logsByBot[activeBotId] = [];
  applyLogSearch();
});

logSearch.addEventListener('input', applyLogSearch);
btnExpandLogs.addEventListener('click', () => setLogsExpanded(!logPanel.classList.contains('log-expanded')));
document.getElementById('btn-open-chest-check').addEventListener('click', () => {
  setLogsExpanded(false);
  const settings = document.getElementById('chest-check-settings');
  settings.open = true;
  settings.querySelector('summary').focus({ preventScroll: true });
  settings.scrollIntoView({ block: 'start' });
});
chestCheckForm.addEventListener('submit', saveChestCheckSettings);
chestCheckForm.addEventListener('input', () => {
  chestCheckSaveStatus.hidden = true;
  renderChestCheckStatus();
});
chestCheckStart.addEventListener('click', () => {
  if (!chestCheckStart.disabled && activeBotId !== 'all') sendSelectedBotCommand('chest_check_start');
});
chestCheckStop.addEventListener('click', () => {
  if (!chestCheckStop.disabled && activeBotId !== 'all') sendSelectedBotCommand('chest_check_stop');
});

// Bật/tắt ẩn hiện mật khẩu
function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    btn.classList.add('active');
    btn.title = 'Ẩn mật khẩu';
    setEyeIcon(btn, 'px-eye-off');
  } else {
    input.type = 'password';
    btn.classList.remove('active');
    btn.title = 'Hiện mật khẩu';
    setEyeIcon(btn, 'px-eye');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  botSelector.addEventListener('change', () => selectBot(botSelector.value));
  document.getElementById('btn-save-storage-transfer').addEventListener('click', saveStorageTransferSettings);
  document.getElementById('storage-transfer-enabled').addEventListener('change', saveStorageTransferSettings);
  fetch('/api/session').then(response => response.json()).then(session => {
    document.getElementById('btn-logout').hidden = !session.loginRequired;
  }).catch(() => {});
  connectWebSocket();
  document.getElementById('cfg-auto-farm-recovery').addEventListener('change', updateRecoverySettingControls);
  addBotModal.addEventListener('click', event => {
    if (event.target === addBotModal) closeAddBotModal();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !addBotModal.classList.contains('hidden')) closeAddBotModal();
    if (event.key === 'Escape' && logPanel.classList.contains('log-expanded')) setLogsExpanded(false);
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/service-worker.js').catch(err => console.warn('[PWA] Không đăng ký được service worker:', err));
  }
});
