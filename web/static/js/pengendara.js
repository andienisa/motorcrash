import { onValue, ref } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { db } from "./firebase-client.js";
import { guardPage } from "./auth-guard.js";
import {
  DEFAULT_DEVICE_CONFIG,
  DEVICE_ID,
  formatNumber,
  formatRegisteredLocation,
  formatRelativeTime,
  formatWibDateTime,
  getDataPaths,
  getInitialSource,
  initDashboardHeader,
  isDeviceOnline,
  renderCallPanel,
  renderHandlingStepper,
  subscribeConnection,
  subscribeServerTime,
} from "./dashboard-common.js";

const BUZZER_LABELS = {
  OFF: "Siaga",
  INTERMITTENT: "Putus-putus",
  CONTINUOUS: "Kontinu",
};

function startPengendaraPage({ profile }) {
  const headerEl = document.getElementById("app-header");
  const disconnectBannerEl = document.getElementById("disconnect-banner");
  const errorBox = document.getElementById("rider-error-box");
  const errorTitle = document.getElementById("rider-error-title");
  const errorMessage = document.getElementById("rider-error-message");

  const loadingEl = document.getElementById("rider-loading-state");
  const emptyEl = document.getElementById("rider-empty-state");
  const emptyMsgEl = document.getElementById("rider-empty-message");
  const dashboardEl = document.getElementById("rider-dashboard");

  const statusCard = document.getElementById("rider-status-card");
  const statusEyebrow = document.getElementById("rider-status-eyebrow");
  const statusTitle = document.getElementById("rider-status-title");
  const statusSub = document.getElementById("rider-status-sub");
  const statusBadge = document.getElementById("rider-status-badge");

  const tiltLabel = document.getElementById("rider-tilt-label");
  const tiltValue = document.getElementById("rider-tilt-value");
  const speedLabel = document.getElementById("rider-speed-label");
  const speedValue = document.getElementById("rider-speed-value");
  const rpmText = document.getElementById("rider-rpm-text");

  const scaleFill = document.getElementById("rider-scale-fill");
  const markerWarn = document.getElementById("rider-marker-warn");
  const markerFall = document.getElementById("rider-marker-fall");
  const thresholdLabel = document.getElementById("rider-threshold-label");
  const actuatorText = document.getElementById("rider-actuator-text");

  const connBadge = document.getElementById("rider-conn-badge");
  const locLabel = document.getElementById("rider-loc-label");
  const locCoords = document.getElementById("rider-loc-coords");
  const locDevice = document.getElementById("rider-loc-device");
  const locSeen = document.getElementById("rider-loc-seen");

  const stepperEl = document.getElementById("rider-stepper");
  const callPanelEl = document.getElementById("rider-call-panel");

  let currentSource = getInitialSource();
  let serverOffsetMs = 0;
  let currentDevice = null;
  let deviceLoaded = false;
  let latestIncidentId = null;
  let latestIncident = null;
  let unsubData = [];

  const header = initDashboardHeader({
    containerEl: headerEl,
    disconnectBannerEl,
    pageTitle: "MONITOR JATUH MOTOR",
    activePage: "pengendara",
    profile,
    initialSource: currentSource,
    showSourceToggle: true,
    onSourceChange: (nextSource) => {
      currentSource = nextSource;
      attachSourceListeners();
    },
  });

  const getServerNow = () => Date.now() + serverOffsetMs;

  function showError(title, errOrMsg) {
    const code = errOrMsg && typeof errOrMsg.code === "string" ? ` (${errOrMsg.code})` : "";
    const msg =
      typeof errOrMsg === "string"
        ? errOrMsg
        : errOrMsg && errOrMsg.message
          ? errOrMsg.message
          : "Terjadi kesalahan saat membaca data Firebase.";
    errorTitle.textContent = `${title}${code}`;
    errorMessage.textContent = msg;
    errorBox.classList.remove("hidden");
  }

  function clearError() {
    errorBox.classList.add("hidden");
  }

  function renderPage() {
    const nowMs = getServerNow();
    if (!deviceLoaded) {
      return;
    }

    loadingEl.classList.add("hidden");

    if (!currentDevice) {
      header.setDeviceStatus({ hasData: false, online: false, nowMs, lastSeen: null });
      dashboardEl.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      emptyMsgEl.textContent =
        currentSource === "simulasi"
          ? "Node simulasi /demo kosong. Jalankan skenario di /uji untuk melihat simulasi kondisi kendaraan."
          : `Perangkat ${DEVICE_ID} belum mengirim data pada jalur /devices.`;
      return;
    }

    emptyEl.classList.add("hidden");
    dashboardEl.classList.remove("hidden");

    const online = isDeviceOnline(currentDevice.lastSeen, nowMs);
    header.setDeviceStatus({
      hasData: true,
      online,
      nowMs,
      lastSeen: currentDevice.lastSeen,
    });

    const state = currentDevice.state || "NORMAL";
    const isJatuh = state === "JATUH";
    const isWaspada = state === "WASPADA";

    statusCard.classList.remove("surface-card--normal", "surface-card--waspada", "surface-card--jatuh");
    statusTitle.classList.remove("is-normal", "is-waspada", "is-jatuh");
    statusBadge.classList.remove("status-badge--normal", "status-badge--waspada", "status-badge--jatuh");
    tiltValue.classList.remove("is-normal", "is-waspada", "is-jatuh");
    scaleFill.classList.remove("is-waspada", "is-jatuh");

    if (isJatuh) {
      statusCard.classList.add("surface-card--jatuh");
      statusTitle.classList.add("is-jatuh");
      statusBadge.classList.add("status-badge--jatuh");
      tiltValue.classList.add("is-jatuh");
      scaleFill.classList.add("is-jatuh");

      statusEyebrow.textContent = "KONDISI MOTOR SAAT INI (KEJADIAN AKTIF)";
      statusTitle.textContent = "JATUH TERKONFIRMASI";
      statusBadge.textContent = "JATUH";
      if (latestIncident && latestIncidentId) {
        statusSub.textContent = `${latestIncidentId} · Terdeteksi ${formatWibDateTime(latestIncident.createdAt)}`;
      } else {
        statusSub.textContent = `Terdeteksi ${formatWibDateTime(currentDevice.lastSeen)}`;
      }
    } else if (isWaspada) {
      statusCard.classList.add("surface-card--waspada");
      statusTitle.classList.add("is-waspada");
      statusBadge.classList.add("status-badge--waspada");
      tiltValue.classList.add("is-waspada");
      scaleFill.classList.add("is-waspada");

      statusEyebrow.textContent = "KONDISI MOTOR SAAT INI";
      statusTitle.textContent = "WASPADA";
      statusBadge.textContent = "WASPADA";
      statusSub.textContent = "Kemiringan melewati ambang waspada · Buzzer peringatan aktif";
    } else {
      statusCard.classList.add("surface-card--normal");
      statusTitle.classList.add("is-normal");
      statusBadge.classList.add("status-badge--normal");
      tiltValue.classList.add("is-normal");

      statusEyebrow.textContent = "KONDISI MOTOR SAAT INI";
      statusTitle.textContent = "NORMAL";
      statusBadge.textContent = "NORMAL";
      statusSub.textContent = "Orientasi stabil · Tidak ada indikasi jatuh terkonfirmasi";
    }

    let displayedTilt = currentDevice.tiltDeg;
    let displayedSpeed = currentDevice.speedKmh;

    if (isJatuh && latestIncident) {
      displayedTilt = typeof latestIncident.peakTiltDeg === "number" ? latestIncident.peakTiltDeg : currentDevice.tiltDeg;
      displayedSpeed =
        typeof latestIncident.speedKmhAtFall === "number" ? latestIncident.speedKmhAtFall : currentDevice.speedKmh;
      const preFallRpm = typeof latestIncident.rpmAtFall === "number" ? latestIncident.rpmAtFall : currentDevice.rpm ?? 0;
      tiltLabel.textContent = "Sudut Puncak (MMA845x)";
      speedLabel.textContent = "Kecepatan Sebelum Jatuh (Hall A3144)";
      rpmText.textContent = `${preFallRpm} RPM → 0 RPM (berhenti setelah jatuh)`;
    } else if (isJatuh) {
      tiltLabel.textContent = "Sudut Puncak (MMA845x)";
      speedLabel.textContent = "Kecepatan Sebelum Jatuh (Hall A3144)";
      rpmText.textContent = `${currentDevice.rpm ?? 0} RPM → 0 RPM (berhenti setelah jatuh)`;
    } else {
      tiltLabel.textContent = "Sudut Kemiringan (MMA845x)";
      speedLabel.textContent = "Kecepatan Estimasi (Hall A3144)";
      rpmText.textContent = `${currentDevice.rpm ?? 0} RPM · Putaran roda`;
    }

    tiltValue.textContent = `${formatNumber(displayedTilt, 1)}°`;
    speedValue.textContent = formatNumber(displayedSpeed, 1);

    const cfg = currentDevice.config || {};
    const warnDeg = typeof cfg.tiltWarnDeg === "number" ? cfg.tiltWarnDeg : DEFAULT_DEVICE_CONFIG.tiltWarnDeg;
    const fallDeg = typeof cfg.tiltFallDeg === "number" ? cfg.tiltFallDeg : DEFAULT_DEVICE_CONFIG.tiltFallDeg;

    const clampedTilt = Math.min(90, Math.max(0, typeof displayedTilt === "number" ? displayedTilt : 0));
    scaleFill.style.width = `${(clampedTilt / 90) * 100}%`;
    markerWarn.style.left = `${Math.min(100, Math.max(0, (warnDeg / 90) * 100))}%`;
    markerFall.style.left = `${Math.min(100, Math.max(0, (fallDeg / 90) * 100))}%`;
    thresholdLabel.textContent = `Ambang waspada ${warnDeg}° · Ambang jatuh ${fallDeg}°`;

    const engineLabel = currentDevice.engineOn ? "Mesin aktif" : "Mesin diputus";
    const buzzerLabel = BUZZER_LABELS[currentDevice.buzzer] || currentDevice.buzzer || "-";
    actuatorText.textContent = `${engineLabel} · Buzzer: ${buzzerLabel}`;

    connBadge.className = online ? "status-badge status-badge--normal" : "status-badge status-badge--jatuh";
    connBadge.textContent = online ? "Online" : "Offline";

    const loc = formatRegisteredLocation(currentDevice, currentDevice);
    locLabel.textContent = loc.label;
    locCoords.textContent = loc.coordsText;
    locDevice.textContent = `${currentDevice.name || "Kendaraan Uji"} (${DEVICE_ID})`;
    locSeen.textContent = `Terakhir terlihat: ${formatWibDateTime(currentDevice.lastSeen)} (${formatRelativeTime(currentDevice.lastSeen, nowMs)})`;

    renderHandlingStepper(stepperEl, latestIncident ? latestIncident.handling : null);
    renderCallPanel(callPanelEl, latestIncident ? latestIncident.call : null);
  }

  function detachSourceListeners() {
    unsubData.forEach((fn) => fn());
    unsubData = [];
  }

  function attachSourceListeners() {
    detachSourceListeners();
    clearError();

    currentDevice = null;
    deviceLoaded = false;
    latestIncidentId = null;
    latestIncident = null;

    loadingEl.classList.remove("hidden");
    emptyEl.classList.add("hidden");
    dashboardEl.classList.add("hidden");

    const { devicePath, incidentsPath } = getDataPaths(currentSource);

    unsubData.push(
      onValue(
        ref(db, devicePath),
        (snapshot) => {
          deviceLoaded = true;
          currentDevice = snapshot.exists() ? snapshot.val() : null;
          renderPage();
        },
        (err) => {
          deviceLoaded = true;
          loadingEl.classList.add("hidden");
          console.error("[pengendara] Gagal membaca perangkat", {
            path: devicePath,
            code: err?.code,
            message: err?.message,
            error: err,
          });
          showError(`Gagal membaca /${devicePath}`, err);
        }
      )
    );

    unsubData.push(
      onValue(
        ref(db, incidentsPath),
        (snapshot) => {
          const map = snapshot.exists() ? snapshot.val() : {};
          const entries = Object.entries(map)
            .filter(([, item]) => item && typeof item === "object" && (item.deviceId || DEVICE_ID) === DEVICE_ID)
            .sort(([, a], [, b]) => (b.createdAt || 0) - (a.createdAt || 0));

          if (entries.length > 0) {
            latestIncidentId = entries[0][0];
            latestIncident = entries[0][1];
          } else {
            latestIncidentId = null;
            latestIncident = null;
          }
          renderPage();
        },
        (err) => {
          console.error("[pengendara] Gagal membaca kejadian", {
            path: incidentsPath,
            code: err?.code,
            message: err?.message,
            error: err,
          });
          showError(`Gagal membaca /${incidentsPath}`, err);
        }
      )
    );
  }

  const unsubServer = subscribeServerTime(
    (offset) => {
      serverOffsetMs = offset;
      renderPage();
    },
    (err) => {
      showError("Gagal membaca offset waktu server", err);
    }
  );

  const unsubConn = subscribeConnection(
    (connected) => {
      header.setConnected(connected);
    },
    (err) => {
      showError("Gagal memantau status koneksi Firebase", err);
    }
  );

  const uiTimer = window.setInterval(renderPage, 1000);

  attachSourceListeners();

  window.addEventListener("beforeunload", () => {
    window.clearInterval(uiTimer);
    detachSourceListeners();
    unsubServer();
    unsubConn();
  });
}

guardPage(["pengendara", "tim"], startPengendaraPage);
