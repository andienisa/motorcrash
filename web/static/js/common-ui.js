import { signOutUser } from "./auth-guard.js";

export const DEVICE_ID = "ESP32-MTR-01";
export const SOURCE_STORAGE_KEY = "mtr_source";
export const THEME_STORAGE_KEY = "mtr_theme";

export const DEFAULT_CONFIG = {
  tiltWarnDeg: 35,
  tiltFallDeg: 65,
  confirmMs: 1000,
  motionWindowMs: 3000,
};

export const DEFAULT_LOCATION = {
  locationLabel: "Lab PENS, Surabaya",
  locationLat: -7.27564,
  locationLng: 112.793755,
};

export const DEFAULT_RIDER = {
  name: "[SIMULASI] Pengendara Uji 01",
  plate: "L 1234 XY",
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

export const NEXT_HANDLING_ACTION = {
  BARU: { next: "DITERIMA", label: "Terima Kejadian" },
  DITERIMA: { next: "MENUJU_LOKASI", label: "Menuju Lokasi" },
  MENUJU_LOKASI: { next: "DI_LOKASI", label: "Tiba di Lokasi" },
  DI_LOKASI: { next: "SELESAI", label: "Selesai (Konfirmasi)" },
};

export const SCENARIOS = [
  { id: 1, title: "1. Berkendara Normal", sub: "4.2° · 312 RPM · NORMAL" },
  { id: 2, title: "2. Belok Tajam", sub: "52.0° · 300 RPM · WASPADA" },
  { id: 3, title: "3. Parkir Miring", sub: "70.0° · 0 RPM · NORMAL" },
  { id: 4, title: "4. Jatuh Stlh Bergerak", sub: "78.4° · 270→0 RPM · JATUH" },
  { id: 5, title: "5. Perangkat Offline", sub: "lastSeen 30 dtk lalu" },
  { id: 6, title: "6. Kirim Ulang (5x)", sub: "Uji idempotensi ID sama" },
];

const wibTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

const wibDateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Jakarta",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

export function formatWibTime(epochMs) {
  if (!Number.isFinite(Number(epochMs)) || Number(epochMs) <= 0) {
    return "--:--:-- WIB";
  }
  return `${wibTimeFmt.format(new Date(Number(epochMs)))} WIB`;
}

export function formatWibDateTime(epochMs) {
  if (!Number.isFinite(Number(epochMs)) || Number(epochMs) <= 0) {
    return "--/-- --:--:-- WIB";
  }
  const formatted = wibDateTimeFmt.format(new Date(Number(epochMs))).replace(",", "");
  return `${formatted} WIB`;
}

export function formatRelativeAge(epochMs, nowMs) {
  const ts = Number(epochMs);
  if (!Number.isFinite(ts) || ts <= 0) return "belum ada data";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHour = Math.floor(diffMin / 60);
  return `${diffHour} jam lalu`;
}

export function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function mapCallStatus(callObj) {
  const status = callObj?.status || "pending";
  const map = {
    pending: { label: "Siaga (Menunggu Pemicu)", steps: 0, tone: "neutral", failed: false },
    queued: { label: "Antre", steps: 1, tone: "warn", failed: false },
    ringing: { label: "Berdering", steps: 2, tone: "warn", failed: false },
    "in-progress": { label: "Diangkat", steps: 3, tone: "ok", failed: false },
    completed: { label: "Selesai", steps: 3, tone: "ok", failed: false },
    busy: { label: "Tidak tersambung (Sibuk)", steps: 2, tone: "fail", failed: true },
    "no-answer": { label: "Tidak tersambung (Tidak dijawab)", steps: 2, tone: "fail", failed: true },
    failed: { label: "Tidak tersambung (Gagal)", steps: 1, tone: "fail", failed: true },
    canceled: { label: "Tidak tersambung (Dibatalkan)", steps: 1, tone: "fail", failed: true },
  };
  return map[status] || map.pending;
}

export function getDataSource(defaultSource = "perangkat") {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get("sumber");
    if (fromUrl === "simulasi" || fromUrl === "perangkat") {
      localStorage.setItem(SOURCE_STORAGE_KEY, fromUrl);
      return fromUrl;
    }
    const stored = localStorage.getItem(SOURCE_STORAGE_KEY);
    if (stored === "simulasi" || stored === "perangkat") {
      return stored;
    }
  } catch (e) {}
  return defaultSource;
}

export function setDataSource(source) {
  const valid = source === "simulasi" ? "simulasi" : "perangkat";
  try {
    localStorage.setItem(SOURCE_STORAGE_KEY, valid);
    const url = new URL(window.location.href);
    url.searchParams.set("sumber", valid);
    window.history.replaceState({}, "", url.toString());
  } catch (e) {}
  return valid;
}

export function getDataPaths(source) {
  if (source === "simulasi") {
    return {
      devicePath: `demo/devices/${DEVICE_ID}`,
      incidentsPath: "demo/incidents",
    };
  }
  return {
    devicePath: `devices/${DEVICE_ID}`,
    incidentsPath: "incidents",
  };
}

export function watchFirebaseConnection(services, { onOffset, onConnected }) {
  const { db, dbMod } = services;
  const unsubOffset = dbMod.onValue(dbMod.ref(db, ".info/serverTimeOffset"), (snap) => {
    const offset = Number(snap.val() || 0);
    if (onOffset) onOffset(Number.isFinite(offset) ? offset : 0);
  });
  const unsubConn = dbMod.onValue(dbMod.ref(db, ".info/connected"), (snap) => {
    if (onConnected) onConnected(Boolean(snap.val()));
  });
  return () => {
    unsubOffset();
    unsubConn();
  };
}

export function createAlertSound(buttonEl) {
  let enabled = false;
  let audioCtx = null;

  const syncUi = () => {
    if (!buttonEl) return;
    buttonEl.setAttribute("aria-pressed", String(enabled));
    buttonEl.textContent = enabled ? "Suara: Aktif" : "Suara: Mati";
  };

  const ensureContext = () => {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  };

  const beep = (freq = 880, durationSec = 0.14, delaySec = 0) => {
    const ctx = ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = ctx.currentTime + delaySec;
    osc.type = "square";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.06, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec);
  };

  if (buttonEl) {
    syncUi();
    buttonEl.addEventListener("click", () => {
      enabled = !enabled;
      if (enabled) {
        ensureContext();
        beep(720, 0.08, 0);
      }
      syncUi();
    });
  }

  return {
    isEnabled: () => enabled,
    playAlert: () => {
      if (!enabled) return;
      beep(880, 0.14, 0);
      beep(660, 0.14, 0.18);
      beep(880, 0.18, 0.36);
    },
  };
}

export function initAppHeader({
  role,
  userName,
  initialSource,
  allowSourceToggle = true,
  onSourceChange,
}) {
  const roleSwitcher = document.getElementById("role-switcher");
  const userLabel = document.getElementById("header-user-label");
  const btnDark = document.getElementById("btn-theme-dark");
  const btnLight = document.getElementById("btn-theme-light");
  const btnLogout = document.getElementById("btn-logout");
  const btnSource = document.getElementById("btn-source-toggle");
  const btnSound = document.getElementById("btn-sound-toggle");
  const simBanner = document.getElementById("banner-simulasi");

  if (roleSwitcher) {
    roleSwitcher.hidden = role !== "tim";
  }
  if (userLabel && userName) {
    userLabel.textContent = `${userName} (${role})`;
  }

  const syncTheme = () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    if (btnDark) btnDark.setAttribute("aria-pressed", String(!isLight));
    if (btnLight) btnLight.setAttribute("aria-pressed", String(isLight));
  };
  syncTheme();

  const applyTheme = (theme) => {
    if (theme === "light") {
      document.documentElement.setAttribute("data-theme", "light");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (e) {}
    syncTheme();
  };

  if (btnDark) btnDark.addEventListener("click", () => applyTheme("dark"));
  if (btnLight) btnLight.addEventListener("click", () => applyTheme("light"));

  let currentSource = initialSource || "perangkat";
  const syncSourceUi = () => {
    if (btnSource) {
      btnSource.dataset.source = currentSource;
      const labelEl = btnSource.querySelector(".source-label");
      if (labelEl) {
        labelEl.textContent = currentSource === "simulasi" ? "SIMULASI" : "PERANGKAT";
      }
    }
    if (simBanner) {
      simBanner.hidden = currentSource !== "simulasi";
    }
  };
  syncSourceUi();

  if (btnSource && allowSourceToggle) {
    btnSource.addEventListener("click", () => {
      currentSource = setDataSource(currentSource === "simulasi" ? "perangkat" : "simulasi");
      syncSourceUi();
      if (onSourceChange) onSourceChange(currentSource);
    });
  }

  if (btnLogout) {
    btnLogout.addEventListener("click", async () => {
      await signOutUser();
      window.location.replace("/");
    });
  }

  const sound = createAlertSound(btnSound);

  return {
    sound,
    setSourceUi: (src) => {
      currentSource = src;
      syncSourceUi();
    },
  };
}

export function createLocationMap(canvasEl, emptyEl) {
  let map = null;
  let marker = null;
  let lastLat = null;
  let lastLng = null;

  const stateColors = {
    NORMAL: "#7FB069",
    WASPADA: "#F2B705",
    JATUH: "#E5322D",
  };

  return {
    update: (lat, lng, vehicleState = "NORMAL") => {
      const nLat = Number(lat);
      const nLng = Number(lng);
      const valid =
        Number.isFinite(nLat) &&
        Number.isFinite(nLng) &&
        !(nLat === 0 && nLng === 0) &&
        Math.abs(nLat) <= 90 &&
        Math.abs(nLng) <= 180;

      if (!valid) {
        if (emptyEl) emptyEl.hidden = false;
        return false;
      }

      if (emptyEl) emptyEl.hidden = true;
      if (typeof window.L === "undefined" || !canvasEl) {
        return true;
      }

      const color = stateColors[vehicleState] || stateColors.NORMAL;
      if (!map) {
        map = window.L.map(canvasEl, {
          zoomControl: true,
          attributionControl: true,
        }).setView([nLat, nLng], 16);

        window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution: "&copy; OpenStreetMap",
        }).addTo(map);

        marker = window.L.circleMarker([nLat, nLng], {
          radius: 9,
          color,
          fillColor: color,
          fillOpacity: 0.7,
          weight: 2,
        }).addTo(map);

        lastLat = nLat;
        lastLng = nLng;
      } else {
        if (lastLat !== nLat || lastLng !== nLng) {
          map.setView([nLat, nLng], map.getZoom() || 16);
          marker.setLatLng([nLat, nLng]);
          lastLat = nLat;
          lastLng = nLng;
        }
        marker.setStyle({ color, fillColor: color });
      }
      return true;
    },
    invalidate: () => {
      if (map) {
        window.setTimeout(() => map.invalidateSize(), 60);
      }
    },
  };
}

export function normalizeIncidentsList(rawObj) {
  if (!rawObj || typeof rawObj !== "object") return [];
  return Object.entries(rawObj)
    .map(([id, data]) => ({
      id,
      ...(data || {}),
    }))
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
}

export function buildDemoDevicePayload({
  state,
  tiltDeg,
  rpm,
  speedKmh,
  engineOn,
  buzzer,
  lastSeen,
  locationLabel,
  locationLat,
  locationLng,
  source,
}) {
  const nLat = Number(locationLat);
  const nLng = Number(locationLng);
  const hasValidCoords =
    Number.isFinite(nLat) &&
    Number.isFinite(nLng) &&
    !(nLat === 0 && nLng === 0) &&
    Math.abs(nLat) <= 90 &&
    Math.abs(nLng) <= 180;

  return {
    name: "Prototipe Kendaraan Uji 1",
    locationLabel: locationLabel || DEFAULT_LOCATION.locationLabel,
    locationLat: hasValidCoords ? nLat : DEFAULT_LOCATION.locationLat,
    locationLng: hasValidCoords ? nLng : DEFAULT_LOCATION.locationLng,
    state,
    tiltDeg: Number(tiltDeg),
    rpm: Number(rpm),
    speedKmh: Number(speedKmh),
    engineOn: Boolean(engineOn),
    buzzer,
    lastSeen: Number(lastSeen),
    source: source || "simulasi",
    config: { ...DEFAULT_CONFIG },
    rider: { ...DEFAULT_RIDER },
  };
}

export function buildDemoIncidentPayload({
  createdAt,
  peakTiltDeg,
  rpmAtFall,
  speedKmhAtFall,
  locationLabel,
  source,
}) {
  const ts = Number(createdAt);
  return {
    deviceId: DEVICE_ID,
    createdAt: ts,
    peakTiltDeg: Number(peakTiltDeg),
    rpmAtFall: Number(rpmAtFall),
    speedKmhAtFall: Number(speedKmhAtFall),
    locationLabel: locationLabel || DEFAULT_LOCATION.locationLabel,
    source: source || "simulasi",
    handling: {
      status: "BARU",
      updatedAt: ts,
    },
    call: {
      status: "ringing",
      sid: `SIM-${String(ts).slice(-6)}`,
      updatedAt: ts,
      toMasked: "kontak uji …0101",
      dryRun: true,
    },
  };
}

export function buildSyncedDryRunCall(inc, { handlingStatus, explicitCallStatus, nowMs }) {
  const prev = inc?.call || {};
  if (prev.dryRun === false) {
    return null;
  }

  const ts = Math.floor(nowMs);
  const sid = prev.sid || `SIM-${String(inc?.createdAt || ts).slice(-6)}`;
  const toMasked = prev.toMasked || "kontak uji …0101";

  if (explicitCallStatus) {
    return {
      status: explicitCallStatus,
      sid,
      updatedAt: ts,
      toMasked,
      dryRun: true,
    };
  }

  const curStatus = prev.status || "pending";
  const terminalFailed = ["busy", "no-answer", "failed", "canceled"].includes(curStatus);
  if (terminalFailed) {
    return null;
  }

  let nextCallStatus = curStatus;
  if (handlingStatus === "DITERIMA") {
    nextCallStatus = "in-progress";
  } else if (handlingStatus === "MENUJU_LOKASI") {
    nextCallStatus = curStatus === "completed" ? "completed" : "in-progress";
  } else if (handlingStatus === "DI_LOKASI" || handlingStatus === "SELESAI") {
    nextCallStatus = "completed";
  }

  if (nextCallStatus === curStatus && prev.sid && prev.updatedAt && prev.toMasked) {
    return null;
  }

  return {
    status: nextCallStatus,
    sid,
    updatedAt: ts,
    toMasked,
    dryRun: true,
  };
}

export async function writeManualDemoTelemetry(
  services,
  { tiltDeg, rpm, wheelMoving, forceState },
  serverNowMs
) {
  const { db, dbMod } = services;
  const now = Math.floor(serverNowMs);
  const clampedTilt = Math.max(0, Math.min(90, Number(tiltDeg)));
  const clampedRpm = wheelMoving ? Math.max(0, Number(rpm)) : 0;
  const speedKmh = Number((clampedRpm * 0.1038).toFixed(1));

  let state = forceState;
  if (!state) {
    if (clampedTilt >= DEFAULT_CONFIG.tiltFallDeg && wheelMoving) {
      state = "JATUH";
    } else if (clampedTilt >= DEFAULT_CONFIG.tiltWarnDeg) {
      state = "WASPADA";
    } else {
      state = "NORMAL";
    }
  }

  const isFall = state === "JATUH";
  const buzzer =
    state === "JATUH"
      ? "CONTINUOUS"
      : state === "WASPADA"
      ? "INTERMITTENT"
      : "OFF";

  const devicePayload = buildDemoDevicePayload({
    state,
    tiltDeg: clampedTilt,
    rpm: isFall ? 0 : clampedRpm,
    speedKmh: isFall ? speedKmh : speedKmh,
    engineOn: !isFall,
    buzzer,
    lastSeen: now,
  });

  await dbMod.set(dbMod.ref(db, `demo/devices/${DEVICE_ID}`), devicePayload);

  if (isFall) {
    const incidentId = `${DEVICE_ID}-${now}`;
    const incPayload = buildDemoIncidentPayload({
      createdAt: now,
      peakTiltDeg: clampedTilt,
      rpmAtFall: clampedRpm > 0 ? clampedRpm : 270,
      speedKmhAtFall: speedKmh > 0 ? speedKmh : 28.0,
    });
    await dbMod.set(dbMod.ref(db, `demo/incidents/${incidentId}`), incPayload);
    return { state, incidentId, createdAt: now };
  }

  return { state, incidentId: null, createdAt: now };
}

export async function writeDemoScenario(services, scenarioId, serverNowMs) {
  const { db, dbMod } = services;
  const now = Math.floor(serverNowMs);
  const deviceRef = dbMod.ref(db, `demo/devices/${DEVICE_ID}`);

  if (scenarioId === 1) {
    await dbMod.set(
      deviceRef,
      buildDemoDevicePayload({
        state: "NORMAL",
        tiltDeg: 4.2,
        rpm: 312,
        speedKmh: 32.4,
        engineOn: true,
        buzzer: "OFF",
        lastSeen: now,
      })
    );
    return { summary: "Skenario 1 aktif: Berkendara Normal (4.2°, 312 RPM)." };
  }

  if (scenarioId === 2) {
    await dbMod.set(
      deviceRef,
      buildDemoDevicePayload({
        state: "WASPADA",
        tiltDeg: 52.0,
        rpm: 300,
        speedKmh: 30.0,
        engineOn: true,
        buzzer: "INTERMITTENT",
        lastSeen: now,
      })
    );
    return { summary: "Skenario 2 aktif: Belok Tajam (52.0°, WASPADA)." };
  }

  if (scenarioId === 3) {
    await dbMod.set(
      deviceRef,
      buildDemoDevicePayload({
        state: "NORMAL",
        tiltDeg: 70.0,
        rpm: 0,
        speedKmh: 0,
        engineOn: true,
        buzzer: "OFF",
        lastSeen: now,
      })
    );
    return { summary: "Skenario 3 aktif: Parkir Miring (70.0°, 0 RPM — tetap NORMAL)." };
  }

  if (scenarioId === 4) {
    await dbMod.set(
      deviceRef,
      buildDemoDevicePayload({
        state: "JATUH",
        tiltDeg: 78.4,
        rpm: 0,
        speedKmh: 28.0,
        engineOn: false,
        buzzer: "CONTINUOUS",
        lastSeen: now,
      })
    );
    const incidentId = `${DEVICE_ID}-${now}`;
    await dbMod.set(
      dbMod.ref(db, `demo/incidents/${incidentId}`),
      buildDemoIncidentPayload({
        createdAt: now,
        peakTiltDeg: 78.4,
        rpmAtFall: 270,
        speedKmhAtFall: 28.0,
      })
    );
    return {
      incidentId,
      createdAt: now,
      summary: `Skenario 4 aktif: JATUH dikirim (${incidentId}).`,
    };
  }

  if (scenarioId === 5) {
    const snap = await dbMod.get(deviceRef);
    const prev = snap.exists() ? snap.val() : null;
    await dbMod.set(
      deviceRef,
      buildDemoDevicePayload({
        state: prev?.state || "NORMAL",
        tiltDeg: prev?.tiltDeg ?? 4.2,
        rpm: prev?.rpm ?? 312,
        speedKmh: prev?.speedKmh ?? 32.4,
        engineOn: prev?.engineOn ?? true,
        buzzer: prev?.buzzer || "OFF",
        lastSeen: now - 30000,
      })
    );
    return { summary: "Skenario 5 aktif: lastSeen disetel 30 detik lalu (Perangkat Offline)." };
  }

  if (scenarioId === 6) {
    const fixedId = `${DEVICE_ID}-${now}`;
    const incPayload = buildDemoIncidentPayload({
      createdAt: now,
      peakTiltDeg: 78.4,
      rpmAtFall: 270,
      speedKmhAtFall: 28.0,
    });
    const attempts = [];
    for (let i = 1; i <= 5; i += 1) {
      try {
        await dbMod.set(dbMod.ref(db, `demo/incidents/${fixedId}`), incPayload);
        attempts.push({ attempt: i, status: "created" });
      } catch (err) {
        const msg = String(err?.code || err?.message || "");
        if (msg.toLowerCase().includes("permission_denied") || msg.toLowerCase().includes("permission")) {
          attempts.push({ attempt: i, status: "idempotent_blocked" });
        } else {
          throw err;
        }
      }
    }
    return {
      incidentId: fixedId,
      createdAt: now,
      attempts,
      summary: `Skenario 6 selesai: ID ${fixedId} dikirim 5x — hanya 1 kejadian tercatat (4 ulangan ditolak aturan !data.exists()).`,
    };
  }

  return { summary: "Skenario tidak dikenal." };
}

export async function resetDemoNode(services) {
  const { db, dbMod } = services;
  await dbMod.remove(dbMod.ref(db, "demo"));
}

export function exportIncidentsCsv(incidents) {
  const headers = [
    "Waktu WIB",
    "ID Kejadian",
    "Perangkat",
    "Sudut Puncak (deg)",
    "RPM Saat Jatuh",
    "Kecepatan (km/jam)",
    "Lokasi Terdaftar",
    "Status Panggilan",
    "Status Penanganan",
    "Sumber",
  ];
  const escapeCell = (val) => {
    const str = String(val ?? "");
    const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const rows = incidents.map((inc) => [
    formatWibDateTime(inc.createdAt),
    inc.id,
    inc.deviceId || DEVICE_ID,
    inc.peakTiltDeg ?? "",
    inc.rpmAtFall ?? "",
    inc.speedKmhAtFall ?? "",
    inc.locationLabel || DEFAULT_LOCATION.locationLabel,
    mapCallStatus(inc.call).label,
    HANDLING_LABELS[inc.handling?.status] || inc.handling?.status || "BARU",
    inc.source || "",
  ]);
  const csv = [headers, ...rows].map((r) => r.map(escapeCell).join(",")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `riwayat-kejadian-${DEVICE_ID}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Pengontrol sensor HP (Geolocation GPS + DeviceMotion/Orientation Akselerometer).
 * Dipakai langsung di /pengendara (auto-request saat dibuka di HP) maupun di /uji.
 */
export function createPhoneSensorController({ onUpdate, onLog, onAlert } = {}) {
  let active = false;
  let watchId = null;
  let checkTimer = null;
  let indoorWheel = false;
  let baselineVec = null;
  let baselineOri = null;
  let latestRawVec = null;
  let latestRawOri = null;
  let tiltDeg = 0;
  let peakTiltDeg = 0;
  let rpmAtFall = 0;
  let speedKmhAtFall = 0;
  let lastMovingAt = 0;
  let lastMovingSpeedKmh = 0;
  let lastMovingRpm = 0;
  let hasMotionData = false;
  let fallCandidateSince = null;
  let latchedFall = false;
  let waitingRearm = false;
  let needsMotionTap = false;
  let gps = {
    lat: null,
    lng: null,
    accuracy: null,
    speedKmh: 0,
    statusText: "Menunggu izin lokasi",
  };

  const emitLog = (msg) => {
    if (onLog) onLog(msg);
  };

  const emitAlert = (msg, tone = "warning") => {
    if (onAlert) onAlert(msg, tone);
  };

  const computeMotionSnapshot = () => {
    const nowMs = Date.now();
    const gpsMoving = gps.speedKmh >= 1.0;
    if (gpsMoving) {
      lastMovingAt = nowMs;
      lastMovingSpeedKmh = gps.speedKmh;
      lastMovingRpm = Math.round(gps.speedKmh / 0.1038);
    } else if (indoorWheel) {
      lastMovingAt = nowMs;
      if (lastMovingRpm <= 0) lastMovingRpm = 270;
    }

    const recentlyMoved =
      indoorWheel || gpsMoving || (lastMovingAt > 0 && nowMs - lastMovingAt <= DEFAULT_CONFIG.motionWindowMs);

    let rpm = 0;
    if (!latchedFall) {
      if (gpsMoving) {
        rpm = Math.round(gps.speedKmh / 0.1038);
      } else if (indoorWheel) {
        rpm = 270;
      }
    }

    // Kecepatan pada HP murni dari GPS HP (tidak pernah dari goyangan akselerometer)
    const speedKmh = gps.speedKmh;
    return {
      moving: recentlyMoved,
      rpm,
      speedKmh,
      fallRpmRef: gpsMoving ? rpm : indoorWheel ? 270 : lastMovingRpm,
      fallSpeedRef: gpsMoving ? speedKmh : lastMovingSpeedKmh,
    };
  };

  const evaluateState = (moving, fallRpmRef, fallSpeedRef) => {
    if (latchedFall) return "JATUH";
    if (waitingRearm) {
      if (tiltDeg < DEFAULT_CONFIG.tiltWarnDeg) {
        waitingRearm = false;
      } else {
        fallCandidateSince = null;
        return "NORMAL";
      }
    }
    if (tiltDeg >= DEFAULT_CONFIG.tiltFallDeg) {
      if (moving) {
        if (!fallCandidateSince) {
          fallCandidateSince = Date.now();
          peakTiltDeg = tiltDeg;
          rpmAtFall = fallRpmRef;
          speedKmhAtFall = fallSpeedRef;
        } else {
          if (tiltDeg > peakTiltDeg) peakTiltDeg = tiltDeg;
          if (Date.now() - fallCandidateSince >= DEFAULT_CONFIG.confirmMs) {
            latchedFall = true;
            fallCandidateSince = null;
            return "JATUH";
          }
        }
        return "JATUH_CANDIDATE";
      }
      fallCandidateSince = null;
      return "NORMAL";
    }
    fallCandidateSince = null;
    if (tiltDeg >= DEFAULT_CONFIG.tiltWarnDeg) {
      return "WASPADA";
    }
    return "NORMAL";
  };

  const getSnapshot = () => {
    const { moving, rpm, speedKmh, fallRpmRef, fallSpeedRef } = computeMotionSnapshot();
    const evalState = evaluateState(moving, fallRpmRef, fallSpeedRef);
    const state =
      evalState === "JATUH"
        ? "JATUH"
        : evalState === "JATUH_CANDIDATE" || evalState === "WASPADA"
        ? "WASPADA"
        : "NORMAL";
    const fallElapsedMs = fallCandidateSince
      ? Math.min(DEFAULT_CONFIG.confirmMs, Date.now() - fallCandidateSince)
      : 0;
    return {
      active,
      needsHttps: !window.isSecureContext,
      needsMotionTap,
      hasMotionData,
      hasGpsFix: gps.lat !== null && gps.lng !== null,
      tiltDeg,
      peakTiltDeg: latchedFall ? peakTiltDeg : tiltDeg,
      rpmAtFall: latchedFall ? rpmAtFall : rpm,
      speedKmhAtFall: latchedFall ? speedKmhAtFall : speedKmh,
      speedKmh: latchedFall ? speedKmhAtFall : speedKmh,
      rpm: latchedFall ? 0 : rpm,
      moving,
      state,
      evalState,
      fallElapsedMs,
      latchedFall,
      waitingRearm,
      indoorWheel,
      gps: { ...gps },
    };
  };

  const emitUpdate = () => {
    if (onUpdate) onUpdate(getSnapshot());
  };

  const handleDeviceMotion = (event) => {
    if (!active) return;

    const g = event.accelerationIncludingGravity;
    if (g && Number.isFinite(g.x) && Number.isFinite(g.y) && Number.isFinite(g.z)) {
      const norm = Math.hypot(g.x, g.y, g.z);
      if (norm > 1.0) {
        hasMotionData = true;
        const vec = { x: g.x / norm, y: g.y / norm, z: g.z / norm };
        latestRawVec = vec;
        if (!baselineVec) {
          baselineVec = { ...vec };
        }
        const dot = Math.max(
          -1,
          Math.min(1, vec.x * baselineVec.x + vec.y * baselineVec.y + vec.z * baselineVec.z)
        );
        const rawAngle = Math.min(90, (Math.acos(dot) * 180) / Math.PI);
        tiltDeg = Number((tiltDeg * 0.65 + rawAngle * 0.35).toFixed(1));
      }
    }

    emitUpdate();
  };

  const handleDeviceOrientation = (event) => {
    if (!active || latestRawVec) return;
    if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;

    hasMotionData = true;
    latestRawOri = { beta: event.beta, gamma: event.gamma };
    if (!baselineOri) {
      baselineOri = { ...latestRawOri };
    }
    const dBeta = event.beta - baselineOri.beta;
    const dGamma = event.gamma - baselineOri.gamma;
    const rawAngle = Math.min(90, Math.hypot(dBeta, dGamma));
    tiltDeg = Number((tiltDeg * 0.65 + rawAngle * 0.35).toFixed(1));
    emitUpdate();
  };

  const handleGpsSuccess = (pos) => {
    const { latitude, longitude, accuracy, speed } = pos.coords;
    if (Number.isFinite(latitude) && Number.isFinite(longitude) && !(latitude === 0 && longitude === 0)) {
      gps.lat = latitude;
      gps.lng = longitude;
      gps.accuracy = Number.isFinite(accuracy) ? accuracy : null;
      const rawKmh = Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : 0;
      gps.speedKmh = rawKmh >= 1.0 ? Number(rawKmh.toFixed(1)) : 0;
      const accTxt = gps.accuracy !== null ? ` (±${Math.round(gps.accuracy)} m)` : "";
      gps.statusText = `${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)}${accTxt}`;
      emitAlert("", "warning");
      emitUpdate();
    }
  };

  const startGpsWatch = () => {
    if (!("geolocation" in navigator)) {
      gps.statusText = "Browser tidak mendukung GPS";
      emitAlert("Peramban ini tidak mendukung Geolocation API.", "danger");
      emitLog("Peramban tidak mendukung Geolocation API.");
      emitUpdate();
      return;
    }

    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }

    gps.statusText = "Meminta izin & mencari lokasi HP...";
    emitAlert("Meminta izin akses lokasi (GPS) di browser HP...", "warning");
    emitUpdate();

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleGpsSuccess(pos);
        emitLog(
          `Lokasi awal HP ditemukan (${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}).`
        );
      },
      () => {},
      {
        enableHighAccuracy: false,
        maximumAge: 60000,
        timeout: 10000,
      }
    );

    const attachWatch = (highAccuracy) => {
      watchId = navigator.geolocation.watchPosition(
        handleGpsSuccess,
        (err) => {
          if (err.code === 1) {
            gps.statusText = "Izin lokasi ditolak";
            emitAlert(
              "Izin Lokasi ditolak di browser HP. Buka ikon gembok di bilah alamat browser -> izinkan Lokasi (Location) -> tekan Ambil GPS Ulang.",
              "danger"
            );
            emitLog("GPS ditolak pengguna (PERMISSION_DENIED).");
            emitUpdate();
            return;
          }
          if (highAccuracy && (err.code === 2 || err.code === 3)) {
            navigator.geolocation.clearWatch(watchId);
            watchId = null;
            gps.statusText = "Mencari lokasi Wi-Fi / seluler...";
            emitAlert(
              "Sinyal GPS satelit lambat di dalam ruangan, beralih ke lokasi jaringan Wi-Fi/seluler...",
              "warning"
            );
            emitLog("GPS akurasi tinggi timeout/tidak tersedia, mencoba mode jaringan Wi-Fi/seluler.");
            attachWatch(false);
            return;
          }
          gps.statusText = `GPS belum tersedia (${err.message})`;
          emitAlert(
            `Lokasi belum bisa dibaca (${err.message}). Pastikan GPS/Lokasi HP aktif lalu tekan Ambil GPS Ulang.`,
            "warning"
          );
          emitLog(`GPS HP belum tersedia (${err.message}).`);
          emitUpdate();
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: highAccuracy ? 3000 : 15000,
          timeout: highAccuracy ? 15000 : 20000,
        }
      );
    };

    attachWatch(true);
  };

  const attachMotionListeners = () => {
    window.removeEventListener("devicemotion", handleDeviceMotion);
    window.removeEventListener("deviceorientation", handleDeviceOrientation);
    window.addEventListener("devicemotion", handleDeviceMotion);
    window.addEventListener("deviceorientation", handleDeviceOrientation);
  };

  const requestMotionPermission = async () => {
    try {
      if (
        typeof window.DeviceMotionEvent !== "undefined" &&
        typeof window.DeviceMotionEvent.requestPermission === "function"
      ) {
        const motionPerm = await window.DeviceMotionEvent.requestPermission();
        if (motionPerm !== "granted") {
          emitAlert("Izin sensor gerak (Akselerometer) ditolak di browser.", "danger");
          emitLog("Izin sensor gerak (DeviceMotion) ditolak.");
          return false;
        }
      }
      if (
        typeof window.DeviceOrientationEvent !== "undefined" &&
        typeof window.DeviceOrientationEvent.requestPermission === "function"
      ) {
        await window.DeviceOrientationEvent.requestPermission();
      }
      needsMotionTap = false;
      attachMotionListeners();
      emitAlert("", "warning");
      emitUpdate();
      return true;
    } catch (err) {
      emitAlert(`Izin sensor gerak gagal: ${err.message}`, "danger");
      emitLog(`Izin sensor gerak gagal: ${err.message}`);
      return false;
    }
  };

  const start = async ({ auto = false } = {}) => {
    if (!window.isSecureContext) {
      emitAlert(
        `Browser memblokir GPS & Akselerometer di ${window.location.origin} karena bukan HTTPS. Jalankan cloudflared tunnel --url http://127.0.0.1:5001 di laptop lalu buka link HTTPS-nya di HP.`,
        "danger"
      );
      emitLog("Sensor HP butuh HTTPS atau localhost.");
      emitUpdate();
      return { started: false, needsHttps: true };
    }

    active = true;
    baselineVec = null;
    baselineOri = null;
    latestRawVec = null;
    latestRawOri = null;
    tiltDeg = 0;
    fallCandidateSince = null;

    // Selalu minta izin GPS langsung saat dimulai (Android, iOS, Desktop)
    startGpsWatch();

    if (checkTimer) {
      window.clearInterval(checkTimer);
    }
    checkTimer = window.setInterval(() => {
      if (active) emitUpdate();
    }, 250);

    const requiresIosTap =
      typeof window.DeviceMotionEvent !== "undefined" &&
      typeof window.DeviceMotionEvent.requestPermission === "function";

    if (requiresIosTap && auto) {
      needsMotionTap = true;
      emitUpdate();
      return { started: true, needsMotionTap: true };
    }

    if (requiresIosTap) {
      const ok = await requestMotionPermission();
      return { started: ok, needsMotionTap: !ok };
    }

    needsMotionTap = false;
    attachMotionListeners();
    emitUpdate();
    return { started: true, needsMotionTap: false };
  };

  const stop = () => {
    active = false;
    if (checkTimer) {
      window.clearInterval(checkTimer);
      checkTimer = null;
    }
    if (watchId !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    window.removeEventListener("devicemotion", handleDeviceMotion);
    window.removeEventListener("deviceorientation", handleDeviceOrientation);
    fallCandidateSince = null;
    emitAlert("", "warning");
    emitUpdate();
    emitLog("Mode Sensor HP dihentikan.");
  };

  const calibrate = () => {
    if (latestRawVec) baselineVec = { ...latestRawVec };
    if (latestRawOri) baselineOri = { ...latestRawOri };
    tiltDeg = 0;
    fallCandidateSince = null;
    waitingRearm = false;
    emitUpdate();
    emitLog("Kalibrasi Nol (0°) disimpan pada posisi HP saat ini.");
  };

  const setIndoorWheel = (enabled) => {
    indoorWheel = Boolean(enabled);
    emitUpdate();
  };

  const resetFall = ({ waitTiltNormal = false } = {}) => {
    latchedFall = false;
    fallCandidateSince = null;
    peakTiltDeg = 0;
    rpmAtFall = 0;
    speedKmhAtFall = 0;
    waitingRearm = Boolean(waitTiltNormal && tiltDeg >= DEFAULT_CONFIG.tiltWarnDeg);
    emitUpdate();
    emitLog("Status JATUH direset manual.");
  };

  return {
    start,
    stop,
    retryGps: startGpsWatch,
    requestMotionPermission,
    calibrate,
    setIndoorWheel,
    resetFall,
    getSnapshot,
  };
}
