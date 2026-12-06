import { requireRole } from "./auth-guard.js";
import {
  DEFAULT_CONFIG,
  DEFAULT_LOCATION,
  DEVICE_ID,
  HANDLING_LABELS,
  HANDLING_STEPS,
  buildDemoDevicePayload,
  buildDemoIncidentPayload,
  createLocationMap,
  createPhoneSensorController,
  exportIncidentsCsv,
  formatRelativeAge,
  formatWibDateTime,
  formatWibTime,
  initAppHeader,
  mapCallStatus,
  normalizeIncidentsList,
  watchFirebaseConnection,
} from "./common-ui.js";

const stateLoading = document.getElementById("state-loading");
const stateError = document.getElementById("state-error");
const errorTitle = document.getElementById("error-title");
const errorDesc = document.getElementById("error-desc");
const btnRetry = document.getElementById("btn-retry");
const dashboardContent = document.getElementById("dashboard-content");
const bannerOffline = document.getElementById("banner-offline");

const bannerSensorHp = document.getElementById("banner-sensor-hp");
const hpBannerText = document.getElementById("hp-banner-text");
const btnHpGrantMotion = document.getElementById("btn-hp-grant-motion");
const btnHpCalibrate = document.getElementById("btn-hp-calibrate");
const btnHpRetryGps = document.getElementById("btn-hp-retry-gps");
const btnHpIndoorWheel = document.getElementById("btn-hp-indoor-wheel");
const btnHpResetFall = document.getElementById("btn-hp-reset-fall");

const hdrLiveDot = document.getElementById("hdr-live-dot");
const hdrOnlineText = document.getElementById("hdr-online-text");
const hdrClock = document.getElementById("hdr-clock");

const statusCard = document.getElementById("vehicle-status-card");
const statusCardKicker = document.getElementById("status-card-kicker");
const vehicleBadge = document.getElementById("vehicle-badge");
const vehicleHeroTitle = document.getElementById("vehicle-hero-title");
const vehicleHeroSub = document.getElementById("vehicle-hero-sub");
const metricTilt = document.getElementById("metric-tilt");
const metricSpeed = document.getElementById("metric-speed");
const metricRpm = document.getElementById("metric-rpm");
const tiltFill = document.getElementById("tilt-fill");
const markerWarn = document.getElementById("marker-warn");
const markerFall = document.getElementById("marker-fall");
const labelWarn = document.getElementById("label-warn");
const labelFall = document.getElementById("label-fall");
const actuatorEngine = document.getElementById("actuator-engine");
const actuatorBuzzer = document.getElementById("actuator-buzzer");

const locationFreshness = document.getElementById("location-freshness");
const locationLabel = document.getElementById("location-label");
const locationTime = document.getElementById("location-time");
const locationCoords = document.getElementById("location-coords");
const btnCopyCoords = document.getElementById("btn-copy-coords");
const btnOpenMaps = document.getElementById("btn-open-maps");
const mapController = createLocationMap(
  document.getElementById("pengendara-map"),
  document.getElementById("pengendara-map-empty")
);

const handlingIncidentRef = document.getElementById("handling-incident-ref");
const handlingStepper = document.getElementById("pengendara-stepper");
const handlingMeta = document.getElementById("handling-meta");

const chartPathTilt = document.getElementById("chart-path-tilt");
const chartPathRpm = document.getElementById("chart-path-rpm");
const chartLineWarn = document.getElementById("chart-line-warn");
const chartLineFall = document.getElementById("chart-line-fall");
const chartLblWarn = document.getElementById("chart-lbl-warn");
const chartLblFall = document.getElementById("chart-lbl-fall");
const chartTimeStart = document.getElementById("chart-time-start");
const chartTimeEnd = document.getElementById("chart-time-end");

const callSidBadge = document.getElementById("call-sid-badge");
const callStatusTitle = document.getElementById("call-status-title");
const callStatusDesc = document.getElementById("call-status-desc");
const callStep1 = document.getElementById("call-step-1");
const callStep2 = document.getElementById("call-step-2");
const callStep3 = document.getElementById("call-step-3");
const callModeNote = document.getElementById("call-mode-note");

const historyTbody = document.getElementById("history-tbody");
const historyEmpty = document.getElementById("history-empty");
const historyTableWrap = document.getElementById("history-table-wrap");
const btnExportCsv = document.getElementById("btn-export-csv");

let servicesRef = null;
let headerCtrl = null;
let serverOffsetMs = 0;
let currentDevice = null;
let currentIncidents = [];
let lastVehicleState = null;
let lastChartPushMs = 0;
let hpAlertMessage = "";
let hpAlertTone = "accent";
let hpFirebaseWriteError = "";
let fallIncidentSent = false;
let activeTrackedIncidentId = null;
let lastDevicePushMs = 0;
let lastPushedState = null;
let hpWriteInFlight = false;
let unsubConnection = null;
let unsubData = [];
const telemetryPoints = [];

const phoneSensor = createPhoneSensorController({
  onUpdate: (snap) => {
    renderPhoneBanner(snap);
    renderDeviceState();
    const now = Date.now();
    if ((!isAnyDeviceOnline() || (snap.hasMotionData && !isRealEsp32HardwareOnline())) && now - lastChartPushMs >= 500 && (snap.hasMotionData || snap.hasGpsFix)) {
      lastChartPushMs = now;
      pushTelemetryPoint({
        tiltDeg: snap.tiltDeg,
        rpm: snap.rpm,
        state: snap.state,
      });
    }
    syncPhoneToFirebase(snap);
  },
  onAlert: (msg, tone) => {
    hpAlertMessage = msg;
    hpAlertTone = tone || "warning";
    renderPhoneBanner(phoneSensor.getSnapshot());
  },
});

function serverNow() {
  return Date.now() + serverOffsetMs;
}

function isAnyDeviceOnline() {
  const lastSeen = Number(currentDevice?.lastSeen || 0);
  return Boolean(currentDevice && lastSeen > 0 && serverNow() - lastSeen <= 10000);
}

function isEsp32Online() {
  return isAnyDeviceOnline();
}

function isRealEsp32HardwareOnline() {
  return isAnyDeviceOnline() && currentDevice?.source === "esp32";
}

async function syncPhoneToFirebase(snap) {
  if (!servicesRef || !snap.active || hpWriteInFlight) return;
  if (!snap.hasMotionData && !snap.hasGpsFix) return;
  if (isRealEsp32HardwareOnline()) return;
  // Jika perangkat lain (HP) sedang aktif mengirim sensor-hp dan perangkat ini tidak punya sensor gerak (mis. laptop), jangan timpa
  if (!snap.hasMotionData && isAnyDeviceOnline() && currentDevice?.source === "sensor-hp") return;

  const needsFallIncident = Boolean(snap.latchedFall && !fallIncidentSent);
  const stateChanged = lastPushedState !== snap.state;
  const elapsed = Date.now() - lastDevicePushMs;
  if (!needsFallIncident && !stateChanged && elapsed < 600) {
    return;
  }

  hpWriteInFlight = true;
  if (needsFallIncident) {
    fallIncidentSent = true;
  }

  const { db, dbMod } = servicesRef;
  const now = Math.floor(serverNow());
  const isFall = snap.state === "JATUH";
  const buzzer =
    snap.state === "JATUH"
      ? "CONTINUOUS"
      : snap.state === "WASPADA"
      ? "INTERMITTENT"
      : "OFF";
  const locLabel = snap.hasGpsFix
    ? `GPS HP (${snap.gps.lat.toFixed(5)}, ${snap.gps.lng.toFixed(5)})`
    : currentDevice?.locationLabel || DEFAULT_LOCATION.locationLabel;

  try {
    await dbMod.set(
      dbMod.ref(db, `devices/${DEVICE_ID}`),
      buildDemoDevicePayload({
        state: snap.state,
        tiltDeg: Number(snap.tiltDeg.toFixed(1)),
        rpm: isFall ? 0 : snap.rpm,
        speedKmh: snap.speedKmh,
        engineOn: !isFall,
        buzzer,
        lastSeen: now,
        locationLabel: locLabel,
        locationLat: snap.hasGpsFix ? snap.gps.lat : currentDevice?.locationLat ?? null,
        locationLng: snap.hasGpsFix ? snap.gps.lng : currentDevice?.locationLng ?? null,
        source: "sensor-hp",
      })
    );
    lastDevicePushMs = Date.now();
    lastPushedState = snap.state;

    if (needsFallIncident) {
      const incidentId = `${DEVICE_ID}-${now}`;
      await dbMod.set(
        dbMod.ref(db, `incidents/${incidentId}`),
        buildDemoIncidentPayload({
          createdAt: now,
          peakTiltDeg: Number((snap.peakTiltDeg || snap.tiltDeg).toFixed(1)),
          rpmAtFall: snap.rpmAtFall > 0 ? snap.rpmAtFall : 270,
          speedKmhAtFall: snap.speedKmhAtFall > 0 ? snap.speedKmhAtFall : 28.0,
          locationLabel: locLabel,
          source: "sensor-hp",
        })
      );
    }

    if (hpFirebaseWriteError) {
      hpFirebaseWriteError = "";
      renderPhoneBanner(snap);
    }
  } catch (err) {
    if (needsFallIncident) {
      fallIncidentSent = false;
    }
    const msg = String(err?.code || err?.message || "");
    if (msg.toLowerCase().includes("permission")) {
      hpFirebaseWriteError =
        "Gagal mengirim kejadian ke Firebase (PERMISSION_DENIED). Salin isi firebase/database.rules.json lalu klik Publish di Firebase Console -> Realtime Database -> Rules.";
    } else {
      hpFirebaseWriteError = `Gagal mengirim data HP ke Firebase: ${msg}`;
    }
    renderPhoneBanner(snap);
  } finally {
    hpWriteInFlight = false;
  }
}

function showErrorState(title, message) {
  stateLoading.hidden = true;
  dashboardContent.hidden = true;
  errorTitle.textContent = title;
  errorDesc.textContent = message;
  stateError.hidden = false;
}

function renderPhoneBanner(snap) {
  if (!bannerSensorHp) return;
  bannerSensorHp.hidden = false;

  btnHpGrantMotion.hidden = !snap.needsMotionTap;
  btnHpCalibrate.disabled = !snap.active || snap.needsMotionTap;
  btnHpRetryGps.disabled = snap.needsHttps;
  btnHpResetFall.hidden = !snap.latchedFall;
  btnHpIndoorWheel.setAttribute("aria-pressed", String(snap.indoorWheel));
  btnHpIndoorWheel.classList.toggle("btn-active", snap.indoorWheel);
  btnHpIndoorWheel.textContent = snap.indoorWheel ? "Roda Uji: Aktif" : "Roda Uji: Mati";

  if (snap.needsHttps) {
    bannerSensorHp.dataset.tone = "danger";
    hpBannerText.textContent =
      `Sensor HP butuh HTTPS — Anda membuka ${window.location.origin}. Buka lewat tunnel HTTPS (cloudflared) agar GPS & Akselerometer HP langsung aktif.`;
    return;
  }

  if (hpFirebaseWriteError) {
    bannerSensorHp.dataset.tone = "danger";
    hpBannerText.textContent = hpFirebaseWriteError;
    return;
  }

  if (hpAlertMessage) {
    bannerSensorHp.dataset.tone = hpAlertTone;
    hpBannerText.textContent = hpAlertMessage;
    return;
  }

  bannerSensorHp.dataset.tone = "accent";
  if (isRealEsp32HardwareOnline()) {
    hpBannerText.textContent = "Perangkat ESP32 Online — menampilkan data utama dari ESP32.";
    return;
  }

  const gpsSummary = snap.hasGpsFix
    ? `GPS terkunci (${snap.gps.lat.toFixed(5)}, ${snap.gps.lng.toFixed(5)})`
    : snap.gps.statusText;
  const motionSummary = snap.needsMotionTap
    ? "Ketuk 'Izinkan Sensor Gerak HP' untuk akselerometer"
    : snap.hasMotionData
    ? `Akselerometer aktif (${snap.tiltDeg.toFixed(1)}°)`
    : "Menunggu data akselerometer HP";
  const parkedHint =
    snap.waitingRearm
      ? " · Kejadian selesai: tegakkan HP (< 35°) atau tekan Kalibrasi 0° untuk aktifkan deteksi lagi"
      : snap.tiltDeg >= DEFAULT_CONFIG.tiltFallDeg && !snap.moving && !snap.latchedFall
      ? " · Parkir miring (roda diam): aktifkan 'Roda Uji' atau gerakkan HP untuk kirim JATUH ke Petugas"
      : "";
  hpBannerText.textContent = `Sensor HP: ${gpsSummary} · ${motionSummary}${parkedHint}`;
}

function renderClockAndOnline() {
  const now = serverNow();
  hdrClock.textContent = formatWibTime(now);

  const lastSeen = Number(currentDevice?.lastSeen || 0);
  const anyOnline = isAnyDeviceOnline();
  const realEspOnline = isRealEsp32HardwareOnline();
  const hpSnap = phoneSensor.getSnapshot();
  const hpReady = !anyOnline && (hpSnap.hasGpsFix || hpSnap.hasMotionData);

  if (realEspOnline) {
    hdrLiveDot.dataset.state = "online";
    hdrOnlineText.textContent = "ESP32: Online";
    locationFreshness.textContent = `Terakhir ${formatRelativeAge(lastSeen, now)}`;
    return;
  }

  if (anyOnline && currentDevice?.source === "sensor-hp") {
    hdrLiveDot.dataset.state = "online";
    hdrOnlineText.textContent = "Sensor HP: Online (Terkirim ke Firebase)";
    locationFreshness.textContent = `Terakhir ${formatRelativeAge(lastSeen, now)}`;
    return;
  }

  if (hpReady) {
    hdrLiveDot.dataset.state = "online";
    hdrOnlineText.textContent = "Sensor HP: Aktif (Menghubungkan ke Firebase)";
    locationFreshness.textContent = hpSnap.hasGpsFix ? "GPS HP langsung" : "Menunggu GPS HP";
    return;
  }

  hdrLiveDot.dataset.state = "offline";
  hdrOnlineText.textContent = currentDevice
    ? `ESP32: Offline (${formatRelativeAge(lastSeen, now)})`
    : "ESP32 belum terhubung";
  locationFreshness.textContent = currentDevice
    ? `Terakhir ${formatRelativeAge(lastSeen, now)}`
    : "Menunggu data";
}

function renderDeviceState() {
  const hpSnap = phoneSensor.getSnapshot();
  const useLocalPhone =
    !isRealEsp32HardwareOnline() &&
    (hpSnap.hasMotionData || (!isAnyDeviceOnline() && (hpSnap.hasGpsFix || hpSnap.active)));
  const espOnline = isAnyDeviceOnline() && !useLocalPhone;
  const usePhone = useLocalPhone;
  const dev = currentDevice;

  const cfg = {
    tiltWarnDeg: Number(dev?.config?.tiltWarnDeg || DEFAULT_CONFIG.tiltWarnDeg),
    tiltFallDeg: Number(dev?.config?.tiltFallDeg || DEFAULT_CONFIG.tiltFallDeg),
  };

  const warnPct = Math.max(0, Math.min(100, (cfg.tiltWarnDeg / 90) * 100));
  const fallPct = Math.max(0, Math.min(100, (cfg.tiltFallDeg / 90) * 100));
  markerWarn.style.left = `${warnPct.toFixed(2)}%`;
  markerFall.style.left = `${fallPct.toFixed(2)}%`;
  labelWarn.textContent = `Waspada ${cfg.tiltWarnDeg}°`;
  labelFall.textContent = `Jatuh ${cfg.tiltFallDeg}°`;

  const state = espOnline
    ? dev?.state || "NORMAL"
    : usePhone
    ? hpSnap.state
    : dev?.state || "NORMAL";
  const tilt = espOnline
    ? Number(dev?.tiltDeg ?? 0)
    : usePhone
    ? hpSnap.tiltDeg
    : Number(dev?.tiltDeg ?? 0);
  const rpm = espOnline
    ? Number(dev?.rpm ?? 0)
    : usePhone
    ? hpSnap.rpm
    : Number(dev?.rpm ?? 0);
  const speed = espOnline
    ? Number(dev?.speedKmh ?? 0)
    : usePhone
    ? hpSnap.speedKmh
    : Number(dev?.speedKmh ?? 0);
  const engineOn = espOnline
    ? Boolean(dev?.engineOn)
    : usePhone
    ? state !== "JATUH"
    : dev
    ? Boolean(dev.engineOn)
    : true;
  const buzzer = espOnline
    ? dev?.buzzer || "OFF"
    : usePhone
    ? state === "JATUH"
      ? "CONTINUOUS"
      : state === "WASPADA"
      ? "INTERMITTENT"
      : "OFF"
    : dev?.buzzer || "OFF";

  if (lastVehicleState !== "JATUH" && state === "JATUH" && headerCtrl) {
    headerCtrl.sound.playAlert();
  }
  lastVehicleState = state;

  statusCard.dataset.vehicleState = state;
  vehicleBadge.dataset.status = state;
  vehicleBadge.textContent = state;

  const activeFallIncident =
    currentIncidents.find((inc) => inc.handling?.status && inc.handling.status !== "SELESAI") ||
    currentIncidents[0];

  if (state === "JATUH") {
    statusCardKicker.textContent = "Kondisi Motor Saat Ini (Kejadian Aktif)";
    vehicleHeroTitle.textContent = "JATUH TERKONFIRMASI";
    if (espOnline && activeFallIncident) {
      vehicleHeroSub.textContent = `${activeFallIncident.id} · Terdeteksi ${formatWibTime(activeFallIncident.createdAt)}`;
    } else if (usePhone) {
      vehicleHeroSub.textContent = "Terdeteksi oleh sensor HP (ESP32 belum terhubung) · Tekan Reset Jatuh untuk mengulang";
    } else {
      vehicleHeroSub.textContent = "Kemiringan melewati ambang saat roda berputar · Menunggu reset manual";
    }
  } else if (state === "WASPADA") {
    statusCardKicker.textContent = "Kondisi Motor Saat Ini";
    vehicleHeroTitle.textContent = "WASPADA";
    vehicleHeroSub.textContent = usePhone && !espOnline
      ? "Kemiringan HP melewati ambang waspada (35°)"
      : "Kemiringan melewati ambang waspada · Buzzer peringatan aktif";
  } else {
    statusCardKicker.textContent = "Kondisi Motor Saat Ini";
    vehicleHeroTitle.textContent = "NORMAL";
    if (espOnline) {
      vehicleHeroSub.textContent = "Orientasi stabil · Tidak ada indikasi jatuh terkonfirmasi";
    } else if (usePhone) {
      vehicleHeroSub.textContent =
        hpSnap.tiltDeg >= cfg.tiltFallDeg && !hpSnap.moving
          ? "Parkir miring (roda diam, bukan JATUH) · Sensor HP aktif"
          : "Membaca sensor HP langsung (ESP32 belum terhubung)";
    } else {
      vehicleHeroSub.textContent = "Menunggu data perangkat ESP32 atau izin sensor HP...";
    }
  }

  metricTilt.textContent = `${tilt.toFixed(1)}°`;
  metricSpeed.textContent = speed.toFixed(1);
  if (state === "JATUH" && espOnline && activeFallIncident?.rpmAtFall) {
    metricRpm.textContent = `${activeFallIncident.rpmAtFall} → 0 RPM (Hall A3144 · Berhenti)`;
  } else if (usePhone && !espOnline) {
    metricRpm.textContent =
      state === "JATUH"
        ? `${hpSnap.rpmAtFall || 0} → 0 RPM (Gerak → Berhenti)`
        : `${Math.round(rpm)} RPM (Trigger Gerak → Berhenti)`;
  } else {
    metricRpm.textContent = `${Math.round(rpm)} RPM (Hall A3144 · ESP32)`;
  }

  const fillPct = Math.max(0, Math.min(100, (tilt / 90) * 100));
  tiltFill.style.width = `${fillPct.toFixed(1)}%`;

  actuatorEngine.textContent = engineOn ? "Mesin aktif" : "Mesin diputus";
  actuatorEngine.style.color = engineOn ? "var(--status-normal)" : "var(--status-jatuh)";
  actuatorBuzzer.textContent =
    buzzer === "CONTINUOUS"
      ? "Buzzer Kontinu"
      : buzzer === "INTERMITTENT"
      ? "Buzzer Putus-putus"
      : "Buzzer Siaga";

  // Lokasi: prioritaskan koordinat ESP32 jika valid, jika tidak pakai GPS HP langsung
  const devLat = dev?.locationLat;
  const devLng = dev?.locationLng;
  const hasDevCoords =
    Number.isFinite(Number(devLat)) &&
    Number.isFinite(Number(devLng)) &&
    !(Number(devLat) === 0 && Number(devLng) === 0);

  const lat = hasDevCoords ? devLat : hpSnap.hasGpsFix ? hpSnap.gps.lat : null;
  const lng = hasDevCoords ? devLng : hpSnap.hasGpsFix ? hpSnap.gps.lng : null;

  if (hasDevCoords) {
    locationLabel.textContent = dev?.locationLabel || DEFAULT_LOCATION.locationLabel;
    locationTime.textContent = dev?.lastSeen ? formatWibTime(dev.lastSeen) : "--:--:-- WIB";
  } else if (hpSnap.hasGpsFix) {
    const acc = hpSnap.gps.accuracy !== null ? ` (±${Math.round(hpSnap.gps.accuracy)} m)` : "";
    locationLabel.textContent = `GPS HP Langsung${acc}`;
    locationTime.textContent = formatWibTime(serverNow());
  } else {
    locationLabel.textContent = hpSnap.gps.statusText || "Lokasi belum tersedia";
    locationTime.textContent = "--:--:-- WIB";
  }

  const hasCoords = mapController.update(lat, lng, state);
  if (hasCoords) {
    const coordStr = `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;
    locationCoords.textContent = coordStr;
    btnCopyCoords.disabled = false;
    btnOpenMaps.href = `https://maps.google.com/?q=${Number(lat)},${Number(lng)}`;
    btnOpenMaps.removeAttribute("aria-disabled");
  } else {
    locationCoords.textContent = "Lokasi belum tersedia";
    btnCopyCoords.disabled = true;
    btnOpenMaps.href = "https://maps.google.com/";
    btnOpenMaps.setAttribute("aria-disabled", "true");
  }

  renderClockAndOnline();
}

function pushTelemetryPoint(dev) {
  if (!dev) return;
  const now = serverNow();
  telemetryPoints.push({
    ts: now,
    tilt: Number(dev.tiltDeg ?? 0),
    rpm: Number(dev.rpm ?? 0),
    state: dev.state || "NORMAL",
  });
  const cutoff = now - 60000;
  while (telemetryPoints.length > 0 && telemetryPoints[0].ts < cutoff) {
    telemetryPoints.shift();
  }
  if (telemetryPoints.length > 120) {
    telemetryPoints.splice(0, telemetryPoints.length - 120);
  }
  renderChart();
}

function renderChart() {
  const warnDeg = Number(currentDevice?.config?.tiltWarnDeg || DEFAULT_CONFIG.tiltWarnDeg);
  const fallDeg = Number(currentDevice?.config?.tiltFallDeg || DEFAULT_CONFIG.tiltFallDeg);

  const left = 36;
  const right = 644;
  const top = 16;
  const bottom = 166;
  const width = right - left;
  const height = bottom - top;

  const yFromDeg = (deg) => bottom - (Math.max(0, Math.min(90, deg)) / 90) * height;
  const yFromRpm = (rpm) => bottom - (Math.max(0, Math.min(500, rpm)) / 500) * height;

  const warnY = yFromDeg(warnDeg);
  const fallY = yFromDeg(fallDeg);
  chartLineWarn.setAttribute("y1", warnY.toFixed(1));
  chartLineWarn.setAttribute("y2", warnY.toFixed(1));
  chartLineFall.setAttribute("y1", fallY.toFixed(1));
  chartLineFall.setAttribute("y2", fallY.toFixed(1));
  chartLblWarn.setAttribute("y", (warnY + 3).toFixed(1));
  chartLblWarn.textContent = `${warnDeg}°`;
  chartLblFall.setAttribute("y", (fallY + 3).toFixed(1));
  chartLblFall.textContent = `${fallDeg}°`;

  if (telemetryPoints.length === 0) {
    chartPathTilt.setAttribute("points", "");
    chartPathRpm.setAttribute("points", "");
    chartTimeStart.textContent = "--:--:--";
    chartTimeEnd.textContent = "--:--:-- WIB";
    return;
  }

  const endTs = telemetryPoints[telemetryPoints.length - 1].ts;
  const startTs = endTs - 60000;
  const tiltPts = [];
  const rpmPts = [];

  for (const pt of telemetryPoints) {
    const ratio = Math.max(0, Math.min(1, (pt.ts - startTs) / 60000));
    const x = left + ratio * width;
    tiltPts.push(`${x.toFixed(1)},${yFromDeg(pt.tilt).toFixed(1)}`);
    rpmPts.push(`${x.toFixed(1)},${yFromRpm(pt.rpm).toFixed(1)}`);
  }

  chartPathTilt.setAttribute("points", tiltPts.join(" "));
  chartPathRpm.setAttribute("points", rpmPts.join(" "));

  const lastState = telemetryPoints[telemetryPoints.length - 1].state || "NORMAL";
  const strokeColor =
    lastState === "JATUH" ? "#E5322D" : lastState === "WASPADA" ? "#F2B705" : "#7FB069";
  chartPathTilt.setAttribute("stroke", strokeColor);

  chartTimeStart.textContent = formatWibTime(startTs).replace(" WIB", "");
  chartTimeEnd.textContent = formatWibTime(endTs);
}

async function resetDeviceAfterHandled() {
  fallIncidentSent = false;
  lastPushedState = null;

  const snap = phoneSensor.getSnapshot();
  if (snap.latchedFall) {
    phoneSensor.resetFall({ waitTiltNormal: true });
  }

  if (
    servicesRef &&
    currentDevice?.source === "sensor-hp" &&
    currentDevice?.state === "JATUH" &&
    !isRealEsp32HardwareOnline()
  ) {
    const { db, dbMod } = servicesRef;
    const now = Math.floor(serverNow());
    const locLat = snap.hasGpsFix ? snap.gps.lat : currentDevice?.locationLat ?? null;
    const locLng = snap.hasGpsFix ? snap.gps.lng : currentDevice?.locationLng ?? null;
    const locLabel = snap.hasGpsFix
      ? `GPS HP (${snap.gps.lat.toFixed(5)}, ${snap.gps.lng.toFixed(5)})`
      : currentDevice?.locationLabel || DEFAULT_LOCATION.locationLabel;

    try {
      await dbMod.set(
        dbMod.ref(db, `devices/${DEVICE_ID}`),
        buildDemoDevicePayload({
          state: "NORMAL",
          tiltDeg: snap.active && snap.hasMotionData ? Number(snap.tiltDeg.toFixed(1)) : 0,
          rpm: snap.active && snap.hasMotionData ? snap.rpm : 0,
          speedKmh: snap.active && snap.hasMotionData ? snap.speedKmh : 0,
          engineOn: true,
          buzzer: "OFF",
          lastSeen: now,
          locationLabel: locLabel,
          locationLat: locLat,
          locationLng: locLng,
          source: "sensor-hp",
        })
      );
    } catch (e) {}
  }
}

function renderIncidents() {
  const activeInc =
    currentIncidents.find((inc) => inc.handling?.status && inc.handling.status !== "SELESAI") ||
    null;

  if (activeInc) {
    activeTrackedIncidentId = activeInc.id;
  } else if (
    activeTrackedIncidentId !== null ||
    phoneSensor.getSnapshot().latchedFall ||
    (currentDevice?.source === "sensor-hp" && currentDevice?.state === "JATUH")
  ) {
    activeTrackedIncidentId = null;
    resetDeviceAfterHandled();
  }

  const latest = activeInc;
  const lastFinished = !latest ? currentIncidents[0] || null : null;

  const boxes = handlingStepper.querySelectorAll(".step-box");
  if (!latest) {
    handlingIncidentRef.textContent = "Siaga · Tidak ada kejadian aktif";
    handlingMeta.textContent = lastFinished
      ? `Kejadian terakhir (${lastFinished.id}) telah SELESAI ditangani. Siap memantau kejadian baru.`
      : "Belum ada kejadian jatuh yang tercatat di /incidents.";
    boxes.forEach((box) => {
      box.dataset.stepState = "pending";
    });
  } else {
    const status = latest.handling?.status || "BARU";
    const activeIdx = HANDLING_STEPS.indexOf(status);
    handlingIncidentRef.textContent = `${latest.id} · ${HANDLING_LABELS[status] || status}`;
    boxes.forEach((box, idx) => {
      if (idx < activeIdx) {
        box.dataset.stepState = "done";
      } else if (idx === activeIdx) {
        box.dataset.stepState = status === "BARU" ? "current-alert" : "current";
      } else {
        box.dataset.stepState = "pending";
      }
    });
    const byText = latest.handling?.updatedBy || "Sistem";
    const atText = formatWibDateTime(latest.handling?.updatedAt || latest.createdAt);
    handlingMeta.textContent = `Pembaruan terakhir: ${HANDLING_LABELS[status] || status} · Oleh: ${byText} · ${atText}`;
  }

  const callObj = latest?.call || { status: "pending" };
  const mapped = mapCallStatus(callObj);
  callSidBadge.textContent = `SID: ${callObj.sid || "-"}`;
  callStatusTitle.dataset.tone = mapped.tone;
  callStatusTitle.textContent = callObj.updatedAt
    ? `${mapped.label} · ${formatWibTime(callObj.updatedAt)}`
    : mapped.label;

  const masked = callObj.toMasked || "kontak uji terdaftar";
  callStatusDesc.textContent = `Panggilan suara dikirim ke ${masked} hanya saat JATUH terkonfirmasi.`;

  [callStep1, callStep2, callStep3].forEach((el, index) => {
    const stepNumber = index + 1;
    el.dataset.active = String(!mapped.failed && mapped.steps >= stepNumber);
    el.dataset.failed = String(mapped.failed && mapped.steps === stepNumber);
  });

  if (callObj.dryRun) {
    callModeNote.textContent = "Mode uji dry-run";
  } else if (latest) {
    callModeNote.textContent = `Idempoten per ID kejadian (${latest.id})`;
  } else {
    callModeNote.textContent = "Menunggu kejadian jatuh";
  }

  historyTbody.innerHTML = "";
  if (currentIncidents.length === 0) {
    historyEmpty.hidden = false;
    historyTableWrap.hidden = true;
    btnExportCsv.disabled = true;
    return;
  }

  historyEmpty.hidden = true;
  historyTableWrap.hidden = false;
  btnExportCsv.disabled = false;

  for (const inc of currentIncidents) {
    const tr = document.createElement("tr");
    const callInfo = mapCallStatus(inc.call);
    const handlingStatus = HANDLING_LABELS[inc.handling?.status] || inc.handling?.status || "BARU";

    const thTime = document.createElement("th");
    thTime.className = "mono";
    thTime.textContent = formatWibDateTime(inc.createdAt);
    tr.appendChild(thTime);

    const cells = [
      ["ID Kejadian", inc.id, "mono"],
      ["Sudut Puncak", `${Number(inc.peakTiltDeg || 0).toFixed(1)}°`, "mono"],
      ["Kecepatan", `${Number(inc.speedKmhAtFall || 0).toFixed(1)} km/jam`, "mono"],
      ["Lokasi Terdaftar", inc.locationLabel || DEFAULT_LOCATION.locationLabel, ""],
      ["Panggilan", callInfo.label, ""],
      ["Penanganan", handlingStatus, "mono"],
    ];

    for (const [label, text, cls] of cells) {
      const td = document.createElement("td");
      td.setAttribute("data-label", label);
      if (cls) td.className = cls;
      td.textContent = text;
      tr.appendChild(td);
    }

    historyTbody.appendChild(tr);
  }
}

function clearDataListeners() {
  unsubData.forEach((fn) => {
    try {
      fn();
    } catch (e) {}
  });
  unsubData = [];
}

function subscribeToDeviceData() {
  clearDataListeners();
  telemetryPoints.length = 0;

  const { db, dbMod } = servicesRef;
  const devicePath = `devices/${DEVICE_ID}`;
  const incidentsPath = "incidents";

  const unsubDev = dbMod.onValue(
    dbMod.ref(db, devicePath),
    (snap) => {
      stateLoading.hidden = true;
      stateError.hidden = true;
      dashboardContent.hidden = false;
      currentDevice = snap.exists() ? snap.val() : null;
      if (isEsp32Online()) {
        pushTelemetryPoint(currentDevice);
      }
      renderPhoneBanner(phoneSensor.getSnapshot());
      renderDeviceState();
      mapController.invalidate();
    },
    (err) => {
      showErrorState("Gagal memuat data perangkat", `Terjadi kendala membaca ${devicePath} (${err.code || err.message}).`);
    }
  );

  const unsubInc = dbMod.onValue(
    dbMod.ref(db, incidentsPath),
    (snap) => {
      currentIncidents = snap.exists() ? normalizeIncidentsList(snap.val()) : [];
      renderDeviceState();
      renderIncidents();
    },
    (err) => {
      showErrorState("Gagal memuat riwayat kejadian", `Terjadi kendala membaca ${incidentsPath} (${err.code || err.message}).`);
    }
  );

  unsubData.push(unsubDev, unsubInc);
}

btnHpGrantMotion.addEventListener("click", () => {
  phoneSensor.requestMotionPermission();
});

btnHpCalibrate.addEventListener("click", () => {
  phoneSensor.calibrate();
});

btnHpRetryGps.addEventListener("click", () => {
  phoneSensor.retryGps();
});

btnHpIndoorWheel.addEventListener("click", () => {
  const snap = phoneSensor.getSnapshot();
  phoneSensor.setIndoorWheel(!snap.indoorWheel);
});

btnHpResetFall.addEventListener("click", () => {
  fallIncidentSent = false;
  lastPushedState = null;
  phoneSensor.resetFall();
});

btnCopyCoords.addEventListener("click", async () => {
  const txt = locationCoords.textContent;
  if (!txt || txt === "Lokasi belum tersedia") return;
  try {
    await navigator.clipboard.writeText(txt);
    const prev = btnCopyCoords.textContent;
    btnCopyCoords.textContent = "Koordinat Disalin";
    window.setTimeout(() => {
      btnCopyCoords.textContent = prev;
    }, 1600);
  } catch (e) {}
});

btnExportCsv.addEventListener("click", () => {
  exportIncidentsCsv(currentIncidents);
});

btnRetry.addEventListener("click", () => {
  if (servicesRef) {
    stateError.hidden = true;
    stateLoading.hidden = false;
    subscribeToDeviceData();
  } else {
    window.location.reload();
  }
});

document.querySelectorAll(".mobile-nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".mobile-nav-btn").forEach((b) => {
      b.removeAttribute("aria-current");
    });
    btn.setAttribute("aria-current", "true");
    const targetId = btn.dataset.scrollTarget;
    const el = targetId ? document.getElementById(targetId) : null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  });
});

window.setInterval(renderClockAndOnline, 1000);
window.addEventListener("beforeunload", () => {
  phoneSensor.stop();
  clearDataListeners();
  if (unsubConnection) unsubConnection();
});

requireRole(
  ["pengendara", "tim"],
  ({ profile, role, services }) => {
    servicesRef = services;
    headerCtrl = initAppHeader({
      role,
      userName: profile?.name || "Pengguna",
    });

    unsubConnection = watchFirebaseConnection(services, {
      onOffset: (offset) => {
        serverOffsetMs = offset;
      },
      onConnected: (connected) => {
        bannerOffline.hidden = connected;
      },
    });

    subscribeToDeviceData();

    // Langsung minta izin GPS & aktifkan akselerometer saat halaman dibuka di HP
    phoneSensor.start({ auto: true });
  },
  (blockedMsg) => {
    showErrorState("Akses Ditolak", blockedMsg || "Anda tidak punya akses ke halaman ini.");
  }
);
