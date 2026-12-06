import { signOut } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { onValue, ref } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { auth, db } from "./firebase-client.js";

export const DEVICE_ID = "ESP32-MTR-01";
export const ONLINE_THRESHOLD_MS = 10000;

export const DEFAULT_DEVICE_CONFIG = {
  tiltWarnDeg: 35,
  tiltFallDeg: 65,
  confirmMs: 1000,
  motionWindowMs: 3000,
};

export const HANDLING_STEPS = [
  "BARU",
  "DITERIMA",
  "MENUJU_LOKASI",
  "DI_LOKASI",
  "SELESAI",
];

export const HANDLING_LABELS = {
  BARU: "BARU",
  DITERIMA: "DITERIMA",
  MENUJU_LOKASI: "MENUJU LOKASI",
  DI_LOKASI: "DI LOKASI",
  SELESAI: "SELESAI",
};

export const CALL_STATUS_INFO = {
  pending: { text: "Siaga / menunggu pemicu", step: 0, ok: true },
  queued: { text: "Antre", step: 1, ok: true },
  ringing: { text: "Berdering", step: 2, ok: true },
  "in-progress": { text: "Diangkat", step: 3, ok: true },
  completed: { text: "Selesai (diangkat lalu ditutup)", step: 3, ok: true },
  busy: { text: "Tidak tersambung (sibuk)", step: null, ok: false },
  "no-answer": { text: "Tidak tersambung (tidak diangkat)", step: null, ok: false },
  failed: { text: "Tidak tersambung (gagal)", step: null, ok: false },
  canceled: { text: "Tidak tersambung (dibatalkan)", step: null, ok: false },
};

const SOURCE_STORAGE_KEY = "motorcrash:source";

export function getInitialSource() {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get("sumber");
  if (fromQuery === "simulasi" || fromQuery === "perangkat") {
    try {
      localStorage.setItem(SOURCE_STORAGE_KEY, fromQuery);
    } catch {
      // Abaikan jika penyimpanan peramban tidak tersedia.
    }
    return fromQuery;
  }

  try {
    const saved = localStorage.getItem(SOURCE_STORAGE_KEY);
    if (saved === "simulasi" || saved === "perangkat") {
      return saved;
    }
  } catch {
    // Abaikan jika penyimpanan peramban tidak tersedia.
  }

  return "perangkat";
}

export function persistSource(source) {
  const normalized = source === "simulasi" ? "simulasi" : "perangkat";
  try {
    localStorage.setItem(SOURCE_STORAGE_KEY, normalized);
  } catch {
    // Abaikan jika penyimpanan peramban tidak tersedia.
  }
  const url = new URL(window.location.href);
  url.searchParams.set("sumber", normalized);
  window.history.replaceState({}, "", url.toString());
  return normalized;
}

export function getDataPaths(source) {
  if (source === "simulasi") {
    return {
      devicePath: `demo/devices/${DEVICE_ID}`,
      devicesPath: "demo/devices",
      incidentsPath: "demo/incidents",
    };
  }
  return {
    devicePath: `devices/${DEVICE_ID}`,
    devicesPath: "devices",
    incidentsPath: "incidents",
  };
}

export function subscribeServerTime(onOffset, onError = null) {
  return onValue(
    ref(db, ".info/serverTimeOffset"),
    (snapshot) => {
      const val = snapshot.val();
      onOffset(typeof val === "number" ? val : 0);
    },
    (err) => {
      if (typeof onError === "function") {
        onError(err);
      }
    }
  );
}

export function subscribeConnection(onConnected, onError = null) {
  return onValue(
    ref(db, ".info/connected"),
    (snapshot) => {
      onConnected(Boolean(snapshot.val()));
    },
    (err) => {
      if (typeof onError === "function") {
        onError(err);
      }
    }
  );
}

export function isDeviceOnline(lastSeen, nowMs) {
  return typeof lastSeen === "number" && Number.isFinite(lastSeen) && nowMs - lastSeen <= ONLINE_THRESHOLD_MS;
}

const wibTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

const wibDateTimeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function formatWibTime(epochMs) {
  if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) {
    return "-";
  }
  return `${wibTimeFormatter.format(new Date(epochMs))} WIB`;
}

export function formatWibDateTime(epochMs) {
  if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) {
    return "-";
  }
  return `${wibDateTimeFormatter.format(new Date(epochMs)).replace(",", "")} WIB`;
}

export function formatRelativeTime(epochMs, nowMs) {
  if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) {
    return "-";
  }
  const diffSec = Math.max(0, Math.floor((nowMs - epochMs) / 1000));
  if (diffSec < 60) {
    return `${diffSec} dtk lalu`;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} mnt lalu`;
  }
  const diffHour = Math.floor(diffMin / 60);
  return `${diffHour} jam lalu`;
}

export function formatNumber(value, decimals = 1) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return "-";
  }
  return value.toFixed(decimals);
}

export function isPermissionDeniedError(err) {
  const code = err && typeof err.code === "string" ? err.code : "";
  const message = err && typeof err.message === "string" ? err.message : "";
  return code.toUpperCase() === "PERMISSION_DENIED" || /permission[_ ]denied/i.test(message);
}

export function createSoundController(buttonEl) {
  let enabled = false;
  let audioCtx = null;

  function updateButton() {
    if (!buttonEl) return;
    buttonEl.textContent = enabled ? "Suara: Aktif" : "Suara: Mati";
    buttonEl.setAttribute("aria-pressed", String(enabled));
    buttonEl.classList.toggle("is-active", enabled);
  }

  function ensureAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq = 880, durationSec = 0.14, delaySec = 0) {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const startAt = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, startAt);
    gain.gain.setValueAtTime(0.001, startAt);
    gain.gain.exponentialRampToValueAtTime(0.18, startAt + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startAt);
    osc.stop(startAt + durationSec + 0.02);
  }

  if (buttonEl) {
    updateButton();
    buttonEl.addEventListener("click", () => {
      enabled = !enabled;
      if (enabled) {
        playTone(740, 0.08, 0);
      }
      updateButton();
    });
  }

  return {
    isEnabled: () => enabled,
    playAlert: () => {
      if (!enabled) return;
      playTone(880, 0.14, 0);
      playTone(660, 0.16, 0.18);
      playTone(880, 0.18, 0.38);
    },
  };
}

let activeModalCleanup = null;

export function openConfirmModal({
  title,
  message,
  confirmLabel = "Konfirmasi",
  cancelLabel = "Batal",
  danger = false,
  onConfirm,
}) {
  if (typeof activeModalCleanup === "function") {
    activeModalCleanup();
  }

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");

  const card = document.createElement("div");
  card.className = "modal-card";

  const labelEl = document.createElement("p");
  labelEl.className = "section-label";
  labelEl.textContent = "Konfirmasi";

  const titleEl = document.createElement("h2");
  titleEl.className = "modal-title";
  titleEl.textContent = title;

  const messageEl = document.createElement("p");
  messageEl.className = "state-message";
  messageEl.textContent = message;

  const errEl = document.createElement("p");
  errEl.className = "modal-error hidden";
  errEl.setAttribute("role", "alert");

  const actions = document.createElement("div");
  actions.className = "action-row";

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.className = "btn";
  cancelBtn.textContent = `${cancelLabel} (Esc)`;

  const confirmBtn = document.createElement("button");
  confirmBtn.type = "button";
  confirmBtn.className = danger ? "btn btn-danger" : "btn btn-primary";
  confirmBtn.textContent = confirmLabel;

  actions.append(cancelBtn, confirmBtn);
  card.append(labelEl, titleEl, messageEl, errEl, actions);
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);

  const prevFocus = document.activeElement;
  cancelBtn.focus();

  function close() {
    document.removeEventListener("keydown", handleKeydown);
    backdrop.remove();
    activeModalCleanup = null;
    if (prevFocus && typeof prevFocus.focus === "function") {
      prevFocus.focus();
    }
  }

  function handleKeydown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  }

  activeModalCleanup = close;
  document.addEventListener("keydown", handleKeydown);

  cancelBtn.addEventListener("click", close);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) {
      close();
    }
  });

  confirmBtn.addEventListener("click", async () => {
    errEl.classList.add("hidden");
    confirmBtn.disabled = true;
    cancelBtn.disabled = true;
    confirmBtn.textContent = "Memproses...";
    try {
      await onConfirm();
      close();
    } catch (err) {
      confirmBtn.disabled = false;
      cancelBtn.disabled = false;
      confirmBtn.textContent = confirmLabel;
      errEl.textContent =
        err && err.message ? err.message : "Gagal memproses aksi. Periksa koneksi atau izin Anda.";
      errEl.classList.remove("hidden");
    }
  });
}

function buildRoleLink(href, label, isActive) {
  const link = document.createElement("a");
  link.href = href;
  link.textContent = label;
  link.className = isActive ? "seg-item is-active" : "seg-item";
  if (isActive) {
    link.setAttribute("aria-current", "page");
  }
  return link;
}

/**
 * Merender header bersama (M3) serta banner koneksi terputus (M4).
 */
export function initDashboardHeader({
  containerEl,
  disconnectBannerEl,
  pageTitle,
  activePage,
  profile,
  initialSource = "perangkat",
  showSourceToggle = true,
  onSourceChange = null,
}) {
  let currentSource = initialSource;

  containerEl.innerHTML = "";
  containerEl.className = "app-header";

  const inner = document.createElement("div");
  inner.className = "app-header-inner";

  const left = document.createElement("div");
  left.className = "header-left";

  const titleEl = document.createElement("h1");
  titleEl.className = "header-title";
  titleEl.textContent = pageTitle;

  const metaEl = document.createElement("div");
  metaEl.className = "header-meta mono";

  const statusDot = document.createElement("span");
  statusDot.className = "status-dot is-offline";

  const deviceText = document.createElement("span");
  deviceText.textContent = `${DEVICE_ID} · Menunggu data`;

  metaEl.append(statusDot, deviceText);
  left.append(titleEl, metaEl);

  const right = document.createElement("div");
  right.className = "header-right";

  const sourceBtn = document.createElement("button");
  sourceBtn.type = "button";
  sourceBtn.className = "source-badge";

  function updateSourceBadge() {
    if (currentSource === "simulasi") {
      sourceBtn.textContent = "SIMULASI";
      sourceBtn.classList.add("is-simulasi");
      sourceBtn.title = showSourceToggle
        ? "Sumber data simulasi (/demo). Klik untuk beralih ke perangkat nyata."
        : "Menulis dan membaca jalur simulasi (/demo).";
    } else {
      sourceBtn.textContent = "Perangkat Nyata";
      sourceBtn.classList.remove("is-simulasi");
      sourceBtn.title = "Sumber data perangkat nyata. Klik untuk beralih ke mode simulasi.";
    }
    if (!showSourceToggle) {
      sourceBtn.disabled = true;
    }
  }

  updateSourceBadge();

  if (showSourceToggle) {
    sourceBtn.addEventListener("click", () => {
      currentSource = persistSource(currentSource === "simulasi" ? "perangkat" : "simulasi");
      updateSourceBadge();
      if (typeof onSourceChange === "function") {
        onSourceChange(currentSource);
      }
    });
  }

  right.appendChild(sourceBtn);

  if (profile && profile.role === "tim") {
    const switcher = document.createElement("nav");
    switcher.className = "seg-control";
    switcher.setAttribute("aria-label", "Pemilih peran");
    switcher.append(
      buildRoleLink("/pengendara", "Pengendara", activePage === "pengendara"),
      buildRoleLink("/petugas", "Petugas", activePage === "petugas"),
      buildRoleLink("/uji", "Penguji", activePage === "uji")
    );
    right.appendChild(switcher);
  }

  const soundBtn = document.createElement("button");
  soundBtn.type = "button";
  soundBtn.className = "btn btn-sm";
  const soundController = createSoundController(soundBtn);

  const logoutBtn = document.createElement("button");
  logoutBtn.type = "button";
  logoutBtn.className = "btn btn-sm";
  logoutBtn.textContent = "Keluar";
  logoutBtn.addEventListener("click", async () => {
    try {
      await signOut(auth);
    } catch {
      // Tetap kembali ke halaman masuk bila gagal signOut karena jaringan.
    }
    window.location.replace("/");
  });

  right.append(soundBtn, logoutBtn);
  inner.append(left, right);
  containerEl.appendChild(inner);

  return {
    sound: soundController,
    getSource: () => currentSource,
    setConnected(isConnected) {
      if (!disconnectBannerEl) return;
      disconnectBannerEl.classList.toggle("hidden", isConnected);
    },
    setDeviceStatus({ hasData, online, nowMs, lastSeen }) {
      if (!hasData) {
        statusDot.className = "status-dot is-offline";
        deviceText.textContent = `${DEVICE_ID} · Belum ada data · ${formatWibTime(nowMs)}`;
        return;
      }
      if (online) {
        statusDot.className = "status-dot is-online";
        deviceText.textContent = `${DEVICE_ID} · Online · ${formatWibTime(nowMs)}`;
      } else {
        statusDot.className = "status-dot is-offline";
        const seenText = typeof lastSeen === "number" ? formatWibTime(lastSeen) : "-";
        deviceText.textContent = `${DEVICE_ID} · Offline (terakhir ${seenText}) · ${formatWibTime(nowMs)}`;
      }
    },
  };
}

export function formatRegisteredLocation(primaryObj, deviceObj = null) {
  const label =
    (primaryObj && typeof primaryObj.locationLabel === "string" && primaryObj.locationLabel) ||
    (deviceObj && typeof deviceObj.locationLabel === "string" && deviceObj.locationLabel) ||
    "Lokasi belum tersedia";

  const lat =
    deviceObj && typeof deviceObj.locationLat === "number"
      ? deviceObj.locationLat
      : primaryObj && typeof primaryObj.locationLat === "number"
        ? primaryObj.locationLat
        : null;
  const lng =
    deviceObj && typeof deviceObj.locationLng === "number"
      ? deviceObj.locationLng
      : primaryObj && typeof primaryObj.locationLng === "number"
        ? primaryObj.locationLng
        : null;

  const hasCoords =
    typeof lat === "number" &&
    Number.isFinite(lat) &&
    typeof lng === "number" &&
    Number.isFinite(lng) &&
    !(lat === 0 && lng === 0);

  return {
    label,
    coordsText: hasCoords ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : "Koordinat belum tersedia",
  };
}

/**
 * Merender panel panggilan suara (M10) berdasarkan pemetaan status Twilio (Bagian 8.3).
 */
export function renderCallPanel(containerEl, callData) {
  if (!containerEl) return;
  containerEl.innerHTML = "";

  const status = callData && typeof callData.status === "string" ? callData.status : "pending";
  const info = CALL_STATUS_INFO[status] || CALL_STATUS_INFO.pending;

  const statusEl = document.createElement("p");
  statusEl.className = "call-status-title";
  if (!info.ok) {
    statusEl.classList.add("is-failed");
  } else if (status === "in-progress" || status === "completed") {
    statusEl.classList.add("is-ok");
  } else if (status === "queued" || status === "ringing") {
    statusEl.classList.add("is-warn");
  }

  const timeSuffix =
    callData && typeof callData.updatedAt === "number"
      ? ` · ${formatWibTime(callData.updatedAt)}`
      : "";
  statusEl.textContent = `${info.text}${timeSuffix}`;

  const contactEl = document.createElement("p");
  contactEl.className = "state-message";
  if (callData && typeof callData.toMasked === "string" && callData.toMasked.trim()) {
    contactEl.textContent = `Tujuan: ${callData.toMasked}`;
  } else {
    contactEl.textContent = "Tujuan: kontak uji terdaftar (belum ada panggilan aktif)";
  }

  const stepsWrap = document.createElement("div");
  stepsWrap.className = "call-steps";
  const stepNames = ["1. Antre", "2. Berdering", "3. Diangkat"];
  stepNames.forEach((stepLabel, idx) => {
    const stepNum = idx + 1;
    const item = document.createElement("div");
    item.className = "step-pill";
    if (info.step !== null && stepNum <= info.step) {
      item.classList.add(stepNum === info.step ? "is-current-ok" : "is-done");
    }
    item.textContent = stepLabel;
    stepsWrap.appendChild(item);
  });

  const metaEl = document.createElement("p");
  metaEl.className = "meta-text mono";
  const sidPart = `SID: ${callData && callData.sid ? callData.sid : "-"}`;
  const dryRunPart = callData && callData.dryRun ? " · Mode uji dry-run" : "";
  metaEl.textContent = `${sidPart}${dryRunPart}`;

  const noteEl = document.createElement("p");
  noteEl.className = "meta-text";
  noteEl.textContent = "Bukan panggilan ke layanan darurat resmi (112/118/119)";

  containerEl.append(statusEl, contactEl, stepsWrap, metaEl, noteEl);
}

/**
 * Merender stepper penanganan 5 langkah (M11, M14).
 */
export function renderHandlingStepper(containerEl, handlingData) {
  if (!containerEl) return;
  containerEl.innerHTML = "";

  const currentStatus =
    handlingData && typeof handlingData.status === "string" ? handlingData.status : null;
  const activeIdx = currentStatus ? HANDLING_STEPS.indexOf(currentStatus) : -1;

  const list = document.createElement("div");
  list.className = "handling-stepper";

  HANDLING_STEPS.forEach((stepKey, idx) => {
    const item = document.createElement("div");
    item.className = "step-pill";
    if (activeIdx >= 0) {
      if (idx < activeIdx) {
        item.classList.add("is-done");
      } else if (idx === activeIdx) {
        if (stepKey === "BARU") {
          item.classList.add("is-current-danger");
        } else if (stepKey === "SELESAI") {
          item.classList.add("is-current-ok");
        } else {
          item.classList.add("is-current-accent");
        }
      }
    }
    const label = HANDLING_LABELS[stepKey] || stepKey;
    item.textContent = `${idx + 1}. ${label}`;
    list.appendChild(item);
  });

  const metaEl = document.createElement("p");
  metaEl.className = "meta-text";
  if (activeIdx >= 0) {
    const parts = [`Status: ${HANDLING_LABELS[currentStatus] || currentStatus}`];
    if (handlingData.updatedBy) {
      parts.push(`Petugas: ${handlingData.updatedBy}`);
    }
    if (typeof handlingData.updatedAt === "number") {
      parts.push(formatWibDateTime(handlingData.updatedAt));
    }
    metaEl.textContent = parts.join(" · ");
  } else {
    metaEl.textContent = "Belum ada kejadian aktif yang sedang ditangani.";
  }

  containerEl.append(list, metaEl);
}
