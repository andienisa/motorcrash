import { requireRole } from "./auth-guard.js";
import {
  DEFAULT_CONFIG,
  DEFAULT_LOCATION,
  DEVICE_ID,
  SCENARIOS,
  buildDemoDevicePayload,
  buildDemoIncidentPayload,
  formatWibTime,
  initAppHeader,
  normalizeIncidentsList,
  resetDemoNode,
  setDataSource,
  watchFirebaseConnection,
  writeDemoScenario,
  writeManualDemoTelemetry,
} from "./common-ui.js";

const stateLoading = document.getElementById("state-loading");
const stateError = document.getElementById("state-error");
const errorTitle = document.getElementById("error-title");
const errorDesc = document.getElementById("error-desc");
const ujiContent = document.getElementById("uji-content");
const bannerOffline = document.getElementById("banner-offline");

const hdrLiveDot = document.getElementById("hdr-live-dot");
const hdrDemoStatus = document.getElementById("hdr-demo-status");
const hdrClock = document.getElementById("hdr-clock");

const hpSensorBadge = document.getElementById("hp-sensor-badge");
const hpHttpsWarning = document.getElementById("hp-https-warning");
const hpOriginText = document.getElementById("hp-origin-text");
const hpStatusAlert = document.getElementById("hp-status-alert");
const hpTiltEl = document.getElementById("hp-tilt");
const hpSpeedRpmEl = document.getElementById("hp-speed-rpm");
const hpGpsEl = document.getElementById("hp-gps");
const hpMotionEl = document.getElementById("hp-motion");
const btnHpToggle = document.getElementById("btn-hp-toggle");
const btnHpCalibrate = document.getElementById("btn-hp-calibrate");
const btnHpRetryGps = document.getElementById("btn-hp-retry-gps");
const btnHpIndoorWheel = document.getElementById("btn-hp-indoor-wheel");
const btnHpResetFall = document.getElementById("btn-hp-reset-fall");

const ujiScenarioGrid = document.getElementById("uji-scenario-grid");
const activeScenarioLabel = document.getElementById("active-scenario-label");

const sliderTilt = document.getElementById("slider-tilt");
const sliderRpm = document.getElementById("slider-rpm");
const valTilt = document.getElementById("val-tilt");
const valRpm = document.getElementById("val-rpm");
const btnWheelToggle = document.getElementById("btn-wheel-toggle");
const btnSendManual = document.getElementById("btn-send-manual");
const btnSimWaspada = document.getElementById("btn-sim-waspada");
const btnSimJatuh = document.getElementById("btn-sim-jatuh");
const btnResetDemo = document.getElementById("btn-reset-demo");

const ujiDeviceBadge = document.getElementById("uji-device-badge");
const ujiLiveState = document.getElementById("uji-live-state");
const ujiLiveMetrics = document.getElementById("uji-live-metrics");
const ujiLiveActuators = document.getElementById("uji-live-actuators");
const ujiLiveIncCount = document.getElementById("uji-live-inc-count");
const ujiLatency = document.getElementById("uji-latency");
const ujiLogBox = document.getElementById("uji-log-box");

const confirmResetDialog = document.getElementById("dialog-confirm-reset");

let servicesRef = null;
let serverOffsetMs = 0;
let wheelMoving = true;
let activeScenarioId = null;
let pendingWrite = null; // { startPerf }
let unsubConnection = null;
let unsubDemoDev = null;
let unsubDemoInc = null;

// State Mode Sensor HP
let hpActive = false;
let hpWatchId = null;
let hpStreamTimer = null;
let hpIndoorWheel = false;
let hpBaselineVec = null;
let hpBaselineOri = null;
let hpLatestRawVec = null;
let hpLatestRawOri = null;
let hpTiltDeg = 0;
let hpLastMotionAt = 0;
let hpMotionRpm = 0;
let hpGps = {
  lat: null,
  lng: null,
  accuracy: null,
  speedKmh: 0,
  label: DEFAULT_LOCATION.locationLabel,
};
let hpFallCandidateSince = null;
let hpLatchedFall = false;
let hpLastSentState = null;
let hpSending = false;

function serverNow() {
  return Date.now() + serverOffsetMs;
}

function appendLog(text) {
  const row = document.createElement("div");
  row.textContent = `[${formatWibTime(serverNow())}] ${text}`;
  ujiLogBox.prepend(row);
  while (ujiLogBox.children.length > 40) {
    ujiLogBox.removeChild(ujiLogBox.lastElementChild);
  }
}

function computeHpMotionSnapshot() {
  const nowMs = Date.now();
  const gpsMoving = hpGps.speedKmh >= 1.0;
  if (gpsMoving) {
    hpLastMotionAt = nowMs;
  }
  const moving = hpIndoorWheel || gpsMoving || (hpLastMotionAt > 0 && nowMs - hpLastMotionAt <= DEFAULT_CONFIG.motionWindowMs);

  let rpm = 0;
  if (!hpLatchedFall) {
    if (gpsMoving) {
      rpm = Math.round(hpGps.speedKmh / 0.1038);
    } else if (hpIndoorWheel) {
      rpm = 270;
    }
  }

  // Kecepatan pada HP murni dari GPS HP (tidak dari goyangan akselerometer)
  const speedKmh = hpGps.speedKmh;
  return { moving, rpm, speedKmh };
}

function evaluateHpVehicleState(moving) {
  if (hpLatchedFall) {
    return "JATUH";
  }
  if (hpTiltDeg >= DEFAULT_CONFIG.tiltFallDeg) {
    if (moving) {
      return "JATUH_CANDIDATE";
    }
    return "NORMAL";
  }
  if (hpTiltDeg >= DEFAULT_CONFIG.tiltWarnDeg) {
    return "WASPADA";
  }
  return "NORMAL";
}

function syncHpUi() {
  const { moving, rpm, speedKmh } = computeHpMotionSnapshot();
  const evalState = evaluateHpVehicleState(moving);

  hpTiltEl.textContent = `${hpTiltDeg.toFixed(1)}°`;
  hpSpeedRpmEl.textContent = `${speedKmh.toFixed(1)} km/jam · ${rpm} RPM`;

  if (hpGps.lat !== null && hpGps.lng !== null) {
    const acc = hpGps.accuracy !== null ? ` (±${Math.round(hpGps.accuracy)} m)` : "";
    hpGpsEl.textContent = `${hpGps.lat.toFixed(6)}, ${hpGps.lng.toFixed(6)}${acc}`;
  } else if (hpActive) {
    hpGpsEl.textContent = "Mencari sinyal GPS HP...";
  } else {
    hpGpsEl.textContent = "Menunggu izin lokasi";
  }

  if (!hpActive) {
    hpSensorBadge.dataset.status = "NORMAL";
    hpSensorBadge.textContent = "NONAKTIF";
    hpMotionEl.textContent = "Siaga";
  } else if (hpLatchedFall) {
    hpSensorBadge.dataset.status = "JATUH";
    hpSensorBadge.textContent = "JATUH LATCH";
    hpMotionEl.textContent = "JATUH TERKONFIRMASI · Menunggu reset manual";
  } else if (evalState === "JATUH_CANDIDATE") {
    const elapsed = hpFallCandidateSince ? Math.min(1000, Date.now() - hpFallCandidateSince) : 0;
    hpSensorBadge.dataset.status = "WASPADA";
    hpSensorBadge.textContent = "VALIDASI";
    hpMotionEl.textContent = `Validasi jatuh ${elapsed} / ${DEFAULT_CONFIG.confirmMs} ms`;
  } else if (hpTiltDeg >= DEFAULT_CONFIG.tiltFallDeg && !moving) {
    hpSensorBadge.dataset.status = "NORMAL";
    hpSensorBadge.textContent = "AKTIF";
    hpMotionEl.textContent = "Parkir miring (roda diam, bukan JATUH)";
  } else if (evalState === "WASPADA") {
    hpSensorBadge.dataset.status = "WASPADA";
    hpSensorBadge.textContent = "WASPADA";
    hpMotionEl.textContent = moving ? "Bergerak · Sudut waspada" : "Diam · Sudut waspada";
  } else {
    hpSensorBadge.dataset.status = "NORMAL";
    hpSensorBadge.textContent = "AKTIF";
    hpMotionEl.textContent = moving ? "Roda/HP terdeteksi bergerak" : "Diam / stabil";
  }

  btnHpToggle.textContent = hpActive ? "Hentikan Sensor HP" : "Mulai Sensor HP";
  btnHpToggle.classList.toggle("btn-danger", hpActive);
  btnHpToggle.classList.toggle("btn-accent", !hpActive);
  btnHpCalibrate.disabled = !hpActive;
  btnHpRetryGps.disabled = !hpActive;
  btnHpResetFall.disabled = !hpLatchedFall;
  btnHpIndoorWheel.setAttribute("aria-pressed", String(hpIndoorWheel));
  btnHpIndoorWheel.classList.toggle("btn-active", hpIndoorWheel);
  btnHpIndoorWheel.textContent = hpIndoorWheel ? "Roda Uji Ruangan: Aktif" : "Roda Uji Ruangan: Mati";
}

function setHpAlert(message, tone = "warning") {
  if (!hpStatusAlert) return;
  if (!message) {
    hpStatusAlert.hidden = true;
    hpStatusAlert.textContent = "";
    return;
  }
  hpStatusAlert.dataset.tone = tone;
  hpStatusAlert.textContent = message;
  hpStatusAlert.hidden = false;
}

async function pushHpTelemetryToDemo(forceImmediate = false) {
  if (!hpActive || !servicesRef || hpSending) return;
  const { moving, rpm, speedKmh } = computeHpMotionSnapshot();
  const evalState = evaluateHpVehicleState(moving);

  let justLatchedFall = false;
  if (evalState === "JATUH_CANDIDATE") {
    if (!hpFallCandidateSince) {
      hpFallCandidateSince = Date.now();
    } else if (Date.now() - hpFallCandidateSince >= DEFAULT_CONFIG.confirmMs) {
      hpLatchedFall = true;
      hpFallCandidateSince = null;
      justLatchedFall = true;
    }
  } else if (!hpLatchedFall) {
    hpFallCandidateSince = null;
  }

  const finalState = hpLatchedFall
    ? "JATUH"
    : evalState === "JATUH_CANDIDATE"
    ? "WASPADA"
    : evalState;

  if (!forceImmediate && !justLatchedFall && hpLastSentState === finalState && !hpStreamTimer) {
    return;
  }

  hpSending = true;
  try {
    const { db, dbMod } = servicesRef;
    const now = Math.floor(serverNow());
    const isFall = finalState === "JATUH";
    const buzzer =
      finalState === "JATUH"
        ? "CONTINUOUS"
        : finalState === "WASPADA"
        ? "INTERMITTENT"
        : "OFF";

    const locLabel =
      hpGps.lat !== null && hpGps.lng !== null
        ? `GPS HP (${hpGps.lat.toFixed(5)}, ${hpGps.lng.toFixed(5)})`
        : DEFAULT_LOCATION.locationLabel;

    pendingWrite = { startPerf: performance.now() };
    await dbMod.set(
      dbMod.ref(db, `demo/devices/${DEVICE_ID}`),
      buildDemoDevicePayload({
        state: finalState,
        tiltDeg: Number(hpTiltDeg.toFixed(1)),
        rpm: isFall ? 0 : rpm,
        speedKmh,
        engineOn: !isFall,
        buzzer,
        lastSeen: now,
        locationLabel: locLabel,
        locationLat: hpGps.lat,
        locationLng: hpGps.lng,
        source: "simulasi-hp",
      })
    );

    if (justLatchedFall) {
      const incidentId = `${DEVICE_ID}-${now}`;
      await dbMod.set(
        dbMod.ref(db, `demo/incidents/${incidentId}`),
        buildDemoIncidentPayload({
          createdAt: now,
          peakTiltDeg: Number(hpTiltDeg.toFixed(1)),
          rpmAtFall: rpm > 0 ? rpm : 270,
          speedKmhAtFall: speedKmh > 0 ? speedKmh : 28.0,
          locationLabel: locLabel,
          source: "simulasi-hp",
        })
      );
      appendLog(`Sensor HP mendeteksi JATUH (${hpTiltDeg.toFixed(1)}°) -> kejadian ${incidentId} tercatat di /demo.`);
    }

    hpLastSentState = finalState;
  } catch (err) {
    appendLog(`Gagal kirim sensor HP: ${err.message}`);
  } finally {
    hpSending = false;
    syncHpUi();
  }
}

function handleDeviceMotion(event) {
  if (!hpActive) return;

  const g = event.accelerationIncludingGravity;
  if (g && Number.isFinite(g.x) && Number.isFinite(g.y) && Number.isFinite(g.z)) {
    const norm = Math.hypot(g.x, g.y, g.z);
    if (norm > 1.0) {
      const vec = { x: g.x / norm, y: g.y / norm, z: g.z / norm };
      hpLatestRawVec = vec;
      if (!hpBaselineVec) {
        hpBaselineVec = { ...vec };
      }
      const dot = Math.max(
        -1,
        Math.min(
          1,
          vec.x * hpBaselineVec.x + vec.y * hpBaselineVec.y + vec.z * hpBaselineVec.z
        )
      );
      const rawAngle = Math.min(90, (Math.acos(dot) * 180) / Math.PI);
      hpTiltDeg = Number((hpTiltDeg * 0.65 + rawAngle * 0.35).toFixed(1));
    }
  }

  syncHpUi();
}

function handleDeviceOrientation(event) {
  if (!hpActive || hpLatestRawVec) return;
  if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;

  hpLatestRawOri = { beta: event.beta, gamma: event.gamma };
  if (!hpBaselineOri) {
    hpBaselineOri = { ...hpLatestRawOri };
  }
  const dBeta = event.beta - hpBaselineOri.beta;
  const dGamma = event.gamma - hpBaselineOri.gamma;
  const rawAngle = Math.min(90, Math.hypot(dBeta, dGamma));
  hpTiltDeg = Number((hpTiltDeg * 0.65 + rawAngle * 0.35).toFixed(1));
  syncHpUi();
}

function stopHpSensors() {
  hpActive = false;
  if (hpStreamTimer) {
    window.clearInterval(hpStreamTimer);
    hpStreamTimer = null;
  }
  if (hpWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(hpWatchId);
    hpWatchId = null;
  }
  window.removeEventListener("devicemotion", handleDeviceMotion);
  window.removeEventListener("deviceorientation", handleDeviceOrientation);
  hpFallCandidateSince = null;
  setHpAlert("");
  syncHpUi();
  appendLog("Mode Sensor HP dihentikan.");
}

function handleGpsSuccess(pos) {
  const { latitude, longitude, accuracy, speed } = pos.coords;
  if (Number.isFinite(latitude) && Number.isFinite(longitude) && !(latitude === 0 && longitude === 0)) {
    hpGps.lat = latitude;
    hpGps.lng = longitude;
    hpGps.accuracy = Number.isFinite(accuracy) ? accuracy : null;
    const rawKmh = Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : 0;
    hpGps.speedKmh = rawKmh >= 1.0 ? Number(rawKmh.toFixed(1)) : 0;
    setHpAlert("");
    syncHpUi();
  }
}

function startHpGpsWatch() {
  if (!("geolocation" in navigator)) {
    hpGpsEl.textContent = "Browser tidak mendukung GPS";
    setHpAlert("Peramban ini tidak mendukung Geolocation API.", "danger");
    appendLog("Peramban tidak mendukung Geolocation API.");
    return;
  }

  if (hpWatchId !== null) {
    navigator.geolocation.clearWatch(hpWatchId);
    hpWatchId = null;
  }

  hpGpsEl.textContent = "Mencari lokasi HP (Wi-Fi / GPS)...";
  setHpAlert("Meminta izin & posisi GPS HP...", "warning");

  // Pengambilan cepat berbasis Wi-Fi/jaringan seluler agar cepat terkunci di dalam ruangan
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      handleGpsSuccess(pos);
      appendLog(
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
    hpWatchId = navigator.geolocation.watchPosition(
      handleGpsSuccess,
      (err) => {
        if (err.code === 1) {
          hpGpsEl.textContent = "Izin lokasi ditolak";
          setHpAlert(
            "Izin Lokasi ditolak di browser HP. Buka ikon gembok di bilah alamat browser -> izinkan Lokasi (Location) -> tekan Ambil GPS Ulang.",
            "danger"
          );
          appendLog("GPS ditolak pengguna (PERMISSION_DENIED).");
          return;
        }
        if (highAccuracy && (err.code === 2 || err.code === 3)) {
          navigator.geolocation.clearWatch(hpWatchId);
          hpWatchId = null;
          setHpAlert(
            "Sinyal GPS satelit lambat di dalam ruangan, beralih ke lokasi jaringan Wi-Fi/seluler...",
            "warning"
          );
          appendLog("GPS akurasi tinggi timeout/tidak tersedia, mencoba mode jaringan Wi-Fi/seluler.");
          attachWatch(false);
          return;
        }
        hpGpsEl.textContent = `GPS belum tersedia (${err.message})`;
        setHpAlert(
          `Lokasi belum bisa dibaca (${err.message}). Pastikan GPS/Lokasi HP aktif lalu tekan Ambil GPS Ulang.`,
          "warning"
        );
        appendLog(`GPS HP belum tersedia (${err.message}).`);
      },
      {
        enableHighAccuracy: highAccuracy,
        maximumAge: highAccuracy ? 3000 : 15000,
        timeout: highAccuracy ? 15000 : 20000,
      }
    );
  };

  attachWatch(true);
}

async function startHpSensors() {
  if (!window.isSecureContext) {
    hpHttpsWarning.hidden = false;
    setHpAlert(
      `Sensor HP & GPS diblokir karena alamat ${window.location.origin} bukan HTTPS. Buka lewat tunnel HTTPS (cloudflared) agar GPS & akselerometer bisa diakses.`,
      "danger"
    );
    appendLog("Gagal memulai sensor HP: halaman tidak berjalan di HTTPS/localhost.");
    return;
  }

  // Izin iOS Safari wajib dipanggil langsung dari klik pengguna
  try {
    if (
      typeof window.DeviceMotionEvent !== "undefined" &&
      typeof window.DeviceMotionEvent.requestPermission === "function"
    ) {
      const motionPerm = await window.DeviceMotionEvent.requestPermission();
      if (motionPerm !== "granted") {
        setHpAlert("Izin sensor gerak (DeviceMotion) ditolak di browser.", "danger");
        appendLog("Izin sensor gerak (DeviceMotion) ditolak.");
        return;
      }
    }
    if (
      typeof window.DeviceOrientationEvent !== "undefined" &&
      typeof window.DeviceOrientationEvent.requestPermission === "function"
    ) {
      await window.DeviceOrientationEvent.requestPermission();
    }
  } catch (err) {
    setHpAlert(`Izin sensor gerak gagal: ${err.message}`, "danger");
    appendLog(`Izin sensor gerak gagal: ${err.message}`);
    return;
  }

  hpActive = true;
  hpBaselineVec = null;
  hpBaselineOri = null;
  hpLatestRawVec = null;
  hpLatestRawOri = null;
  hpTiltDeg = 0;
  hpFallCandidateSince = null;

  window.addEventListener("devicemotion", handleDeviceMotion);
  window.addEventListener("deviceorientation", handleDeviceOrientation);

  startHpGpsWatch();

  hpStreamTimer = window.setInterval(() => {
    pushHpTelemetryToDemo(false);
  }, 500);

  syncHpUi();
  appendLog("Mode Sensor HP aktif: membaca GPS & Akselerometer dan mengirim ke /demo tiap 500 ms.");
  pushHpTelemetryToDemo(true);
}

btnHpToggle.addEventListener("click", () => {
  if (hpActive) {
    stopHpSensors();
  } else {
    startHpSensors();
  }
});

btnHpRetryGps.addEventListener("click", () => {
  if (!hpActive) return;
  startHpGpsWatch();
});

btnHpCalibrate.addEventListener("click", () => {
  if (hpLatestRawVec) {
    hpBaselineVec = { ...hpLatestRawVec };
  }
  if (hpLatestRawOri) {
    hpBaselineOri = { ...hpLatestRawOri };
  }
  hpTiltDeg = 0;
  hpFallCandidateSince = null;
  syncHpUi();
  appendLog("Kalibrasi Nol (0°) disimpan pada posisi HP saat ini.");
});

btnHpIndoorWheel.addEventListener("click", () => {
  hpIndoorWheel = !hpIndoorWheel;
  syncHpUi();
  appendLog(
    hpIndoorWheel
      ? "Roda uji ruangan diaktifkan (memungkinkan uji JATUH di dalam ruangan)."
      : "Roda uji ruangan dimatikan (memakai gerak GPS/akselerasi nyata)."
  );
});

btnHpResetFall.addEventListener("click", () => {
  hpLatchedFall = false;
  hpFallCandidateSince = null;
  syncHpUi();
  appendLog("Status JATUH direset manual pada Mode Sensor HP.");
  if (hpActive) {
    pushHpTelemetryToDemo(true);
  }
});

function updateSliderLabels() {
  const tilt = Number(sliderTilt.value);
  const rpm = wheelMoving ? Number(sliderRpm.value) : 0;
  const speed = (rpm * 0.1038).toFixed(1);
  valTilt.textContent = `${tilt.toFixed(1)}°`;
  valRpm.textContent = `${rpm} RPM (${speed} km/jam)`;
}

function syncWheelButton() {
  btnWheelToggle.setAttribute("aria-pressed", String(wheelMoving));
  btnWheelToggle.classList.toggle("btn-active", wheelMoving);
  btnWheelToggle.textContent = wheelMoving ? "Roda: Berputar" : "Roda: Berhenti";
  sliderRpm.disabled = !wheelMoving;
  updateSliderLabels();
}

function renderScenarioGrid() {
  ujiScenarioGrid.innerHTML = "";
  for (const sc of SCENARIOS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn scenario-btn${activeScenarioId === sc.id ? " btn-active" : ""}`;
    btn.dataset.scenarioId = String(sc.id);

    const t = document.createElement("span");
    t.textContent = sc.title;
    const s = document.createElement("span");
    s.className = "scenario-btn-sub mono";
    s.textContent = sc.sub;
    btn.appendChild(t);
    btn.appendChild(s);

    btn.addEventListener("click", async () => {
      if (!servicesRef) return;
      activeScenarioId = sc.id;
      renderScenarioGrid();
      activeScenarioLabel.textContent = `Skenario aktif: ${sc.title}`;
      pendingWrite = { startPerf: performance.now() };
      try {
        const res = await writeDemoScenario(servicesRef, sc.id, serverNow());
        appendLog(res.summary);
        if (sc.id === 6 && res.attempts) {
          const detail = res.attempts
            .map((a) => `#${a.attempt}:${a.status === "created" ? "OK" : "Ditolak(!exists)"}`)
            .join(" | ");
          appendLog(`Hasil Kirim Ulang 5x: ${detail}`);
        }
      } catch (err) {
        appendLog(`Gagal menjalankan skenario ${sc.id}: ${err.message}`);
      }
    });

    ujiScenarioGrid.appendChild(btn);
  }
}

function renderDemoDevice(dev) {
  if (!dev) {
    ujiDeviceBadge.dataset.status = "NORMAL";
    ujiDeviceBadge.textContent = "KOSONG";
    ujiLiveState.textContent = "Belum ada data di /demo/devices";
    ujiLiveMetrics.textContent = "-";
    ujiLiveActuators.textContent = "-";
    hdrDemoStatus.textContent = "/demo kosong";
    hdrLiveDot.dataset.state = "offline";
    return;
  }

  const st = dev.state || "NORMAL";
  ujiDeviceBadge.dataset.status = st;
  ujiDeviceBadge.textContent = st;
  ujiLiveState.textContent = `${st} (source: ${dev.source || "simulasi"})`;
  ujiLiveMetrics.textContent = `${Number(dev.tiltDeg ?? 0).toFixed(1)}° · ${Math.round(dev.rpm ?? 0)} RPM · ${Number(dev.speedKmh ?? 0).toFixed(1)} km/jam`;
  ujiLiveActuators.textContent = `${dev.engineOn ? "Mesin aktif" : "Mesin diputus"} · Buzzer ${dev.buzzer || "OFF"}`;
  hdrDemoStatus.textContent = `/demo aktif (${st})`;
  hdrLiveDot.dataset.state = "online";

  if (pendingWrite) {
    const latencyMs = Math.max(1, Math.round(performance.now() - pendingWrite.startPerf));
    const ok = latencyMs <= 5000 ? "Memenuhi target <= 5 dtk" : "Melebihi 5 dtk";
    ujiLatency.textContent = `${latencyMs} ms (${ok})`;
    pendingWrite = null;
  }
}

sliderTilt.addEventListener("input", updateSliderLabels);
sliderRpm.addEventListener("input", updateSliderLabels);
btnWheelToggle.addEventListener("click", () => {
  wheelMoving = !wheelMoving;
  syncWheelButton();
});

btnSendManual.addEventListener("click", async () => {
  if (!servicesRef) return;
  activeScenarioId = null;
  renderScenarioGrid();
  pendingWrite = { startPerf: performance.now() };
  try {
    const res = await writeManualDemoTelemetry(
      servicesRef,
      {
        tiltDeg: Number(sliderTilt.value),
        rpm: Number(sliderRpm.value),
        wheelMoving,
      },
      serverNow()
    );
    appendLog(`Telemetri manual dikirim: ${res.state}${res.incidentId ? ` (${res.incidentId})` : ""}`);
  } catch (err) {
    appendLog(`Gagal mengirim telemetri manual: ${err.message}`);
  }
});

btnSimWaspada.addEventListener("click", async () => {
  if (!servicesRef) return;
  const tilt = Math.max(52, Number(sliderTilt.value));
  sliderTilt.value = String(tilt);
  wheelMoving = true;
  syncWheelButton();
  pendingWrite = { startPerf: performance.now() };
  try {
    await writeManualDemoTelemetry(
      servicesRef,
      { tiltDeg: tilt, rpm: Number(sliderRpm.value) || 300, wheelMoving: true, forceState: "WASPADA" },
      serverNow()
    );
    appendLog(`Simulasikan WASPADA dikirim (${tilt.toFixed(1)}°).`);
  } catch (err) {
    appendLog(`Gagal simulasi WASPADA: ${err.message}`);
  }
});

btnSimJatuh.addEventListener("click", async () => {
  if (!servicesRef) return;
  const tilt = Math.max(78.4, Number(sliderTilt.value));
  sliderTilt.value = String(tilt);
  wheelMoving = true;
  syncWheelButton();
  pendingWrite = { startPerf: performance.now() };
  try {
    const res = await writeManualDemoTelemetry(
      servicesRef,
      { tiltDeg: tilt, rpm: Number(sliderRpm.value) || 270, wheelMoving: true, forceState: "JATUH" },
      serverNow()
    );
    appendLog(`Simulasikan JATUH dikirim (${res.incidentId}).`);
  } catch (err) {
    appendLog(`Gagal simulasi JATUH: ${err.message}`);
  }
});

btnResetDemo.addEventListener("click", () => {
  confirmResetDialog.showModal();
});

confirmResetDialog.addEventListener("close", async () => {
  const chosen = confirmResetDialog.returnValue;
  confirmResetDialog.returnValue = "";
  if (chosen === "confirm" && servicesRef) {
    try {
      await resetDemoNode(servicesRef);
      activeScenarioId = null;
      hpLatchedFall = false;
      hpFallCandidateSince = null;
      activeScenarioLabel.textContent = "Node /demo telah direset";
      renderScenarioGrid();
      syncHpUi();
      appendLog("Reset simulasi selesai: seluruh node /demo dihapus.");
    } catch (err) {
      appendLog(`Gagal reset simulasi: ${err.message}`);
    }
  }
});

window.setInterval(() => {
  hdrClock.textContent = formatWibTime(serverNow());
}, 1000);

window.addEventListener("beforeunload", () => {
  if (hpActive) stopHpSensors();
  if (unsubConnection) unsubConnection();
  if (unsubDemoDev) unsubDemoDev();
  if (unsubDemoInc) unsubDemoInc();
});

requireRole(
  ["tim"],
  ({ profile, role, services }) => {
    servicesRef = services;
    setDataSource("simulasi");
    initAppHeader({
      role,
      userName: profile?.name || "Tim Pengembang",
      initialSource: "simulasi",
      allowSourceToggle: false,
    });

    stateLoading.hidden = true;
    stateError.hidden = true;
    ujiContent.hidden = false;

    if (hpOriginText) {
      hpOriginText.textContent = window.location.origin;
    }
    hpHttpsWarning.hidden = Boolean(window.isSecureContext);
    syncHpUi();
    syncWheelButton();
    renderScenarioGrid();

    unsubConnection = watchFirebaseConnection(services, {
      onOffset: (offset) => {
        serverOffsetMs = offset;
      },
      onConnected: (connected) => {
        bannerOffline.hidden = connected;
      },
    });

    const { db, dbMod } = services;
    unsubDemoDev = dbMod.onValue(dbMod.ref(db, `demo/devices/${DEVICE_ID}`), (snap) => {
      renderDemoDevice(snap.exists() ? snap.val() : null);
    });
    unsubDemoInc = dbMod.onValue(dbMod.ref(db, "demo/incidents"), (snap) => {
      const list = snap.exists() ? normalizeIncidentsList(snap.val()) : [];
      ujiLiveIncCount.textContent = String(list.length);
    });
  },
  (blockedMsg) => {
    stateLoading.hidden = true;
    ujiContent.hidden = true;
    errorTitle.textContent = "Akses Ditolak";
    errorDesc.textContent = blockedMsg || "Anda tidak punya akses ke halaman ini.";
    stateError.hidden = false;
  }
);
