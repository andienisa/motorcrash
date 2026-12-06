import { get, onValue, ref, remove, set, update } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { db } from "./firebase-client.js";
import { guardPage } from "./auth-guard.js";
import {
  DEFAULT_DEVICE_CONFIG,
  DEVICE_ID,
  formatNumber,
  formatWibTime,
  initDashboardHeader,
  isDeviceOnline,
  openConfirmModal,
  subscribeConnection,
  subscribeServerTime,
} from "./dashboard-common.js";

const DEMO_DEVICE_PATH = `demo/devices/${DEVICE_ID}`;
const DEMO_INCIDENTS_PATH = "demo/incidents";
const REGISTERED_LOCATION = {
  name: "Prototipe Kendaraan Uji 1",
  locationLabel: "Lab PENS, Surabaya",
  locationLat: -7.27564,
  locationLng: 112.793755,
};

function estimateSpeedKmh(rpm) {
  return Number((rpm * 0.1).toFixed(1));
}

function buildDevicePayload({ state, tiltDeg, rpm, speedKmh, engineOn, buzzer, lastSeen }) {
  return {
    ...REGISTERED_LOCATION,
    state,
    tiltDeg,
    rpm,
    speedKmh,
    engineOn,
    buzzer,
    lastSeen,
    source: "simulasi",
    config: { ...DEFAULT_DEVICE_CONFIG },
  };
}

function buildIncidentPayload({ createdAt, peakTiltDeg, rpmAtFall, speedKmhAtFall }) {
  const id = `${DEVICE_ID}-${createdAt}`;
  return {
    id,
    data: {
      deviceId: DEVICE_ID,
      createdAt,
      peakTiltDeg,
      rpmAtFall,
      speedKmhAtFall,
      locationLabel: REGISTERED_LOCATION.locationLabel,
      source: "simulasi",
      handling: {
        status: "BARU",
        updatedAt: createdAt,
      },
      call: {
        status: "pending",
        dryRun: false,
      },
    },
  };
}

function getErrorCode(err) {
  return err && typeof err.code === "string" && err.code ? err.code : "UNKNOWN";
}

function getErrorMessage(err) {
  return err && typeof err.message === "string" && err.message
    ? err.message
    : "Terjadi kesalahan saat menulis ke Firebase.";
}

function logDemoWriteError(operation, path, payload, err) {
  console.error(`[uji] Penulisan /demo gagal (${operation})`, {
    code: getErrorCode(err),
    message: getErrorMessage(err),
    path,
    payload,
    error: err,
  });
}

async function writeDemo(operation, path, payload, writerFn) {
  try {
    await writerFn();
  } catch (err) {
    logDemoWriteError(operation, path, payload, err);
    throw err;
  }
}

function startSimulatorPage({ profile }) {
  const headerEl = document.getElementById("app-header");
  const disconnectBannerEl = document.getElementById("disconnect-banner");
  const errorBox = document.getElementById("uji-error-box");
  const errorTitle = document.getElementById("uji-error-title");
  const errorMessage = document.getElementById("uji-error-message");
  const feedbackBox = document.getElementById("uji-feedback");
  const feedbackTitle = document.getElementById("uji-feedback-title");
  const feedbackMessage = document.getElementById("uji-feedback-message");

  const loadingEl = document.getElementById("uji-loading-state");
  const emptyEl = document.getElementById("uji-empty-state");
  const emptyMessageEl = document.getElementById("uji-empty-message");
  const summaryEl = document.getElementById("uji-device-summary");
  const badgeEl = document.getElementById("uji-device-badge");
  const sumTiltEl = document.getElementById("uji-sum-tilt");
  const sumSpeedEl = document.getElementById("uji-sum-speed");
  const sumRpmEl = document.getElementById("uji-sum-rpm");
  const sumActuatorEl = document.getElementById("uji-sum-actuator");
  const sumIncidentsEl = document.getElementById("uji-sum-incidents");
  const sumSourceEl = document.getElementById("uji-sum-source");

  const sliderTilt = document.getElementById("slider-tilt");
  const sliderTiltVal = document.getElementById("slider-tilt-val");
  const sliderRpm = document.getElementById("slider-rpm");
  const sliderRpmVal = document.getElementById("slider-rpm-val");
  const toggleWheelBtn = document.getElementById("btn-toggle-wheel");
  const sendNormalBtn = document.getElementById("btn-send-normal");
  const sendWaspadaBtn = document.getElementById("btn-send-waspada");
  const sendJatuhBtn = document.getElementById("btn-send-jatuh");
  const resetBtn = document.getElementById("btn-reset-sim");
  const scenarioButtons = Array.from(document.querySelectorAll("[data-scenario]"));

  const header = initDashboardHeader({
    containerEl: headerEl,
    disconnectBannerEl,
    pageTitle: "PENGUJI SIMULATOR",
    activePage: "uji",
    profile,
    initialSource: "simulasi",
    showSourceToggle: false,
  });

  let serverOffsetMs = 0;
  let currentDevice = null;
  let currentIncidents = {};
  let latestIncidentId = null;
  let lastFallIncidentId = null;
  let lastNonZeroRpm = 312;
  let deviceLoaded = false;

  const getServerNow = () => Date.now() + serverOffsetMs;

  function showFeedback(message, { variant = "normal", title = null } = {}) {
    feedbackBox.classList.remove("hidden", "state-box--error", "state-box--danger");
    if (variant === "error") {
      feedbackBox.classList.add("state-box--danger");
      feedbackTitle.textContent = title || "Aksi simulasi gagal";
    } else {
      feedbackTitle.textContent = title || "Aksi simulasi berhasil";
    }
    feedbackMessage.textContent = message;
  }

  function showError(title, message) {
    errorTitle.textContent = title;
    errorMessage.textContent = message;
    errorBox.classList.remove("hidden");
  }

  function clearError() {
    errorBox.classList.add("hidden");
  }

  function setActiveScenario(scenarioNum) {
    scenarioButtons.forEach((btn) => {
      const isMatch = btn.dataset.scenario === String(scenarioNum);
      btn.classList.toggle("is-active-scenario", isMatch);
      btn.setAttribute("aria-pressed", String(isMatch));
    });
  }

  function updateSliderLabels() {
    const tilt = Number(sliderTilt.value);
    const rpm = Number(sliderRpm.value);
    const speed = estimateSpeedKmh(rpm);
    if (rpm > 0) {
      lastNonZeroRpm = rpm;
    }
    sliderTiltVal.textContent = `${formatNumber(tilt, 1)}°`;
    sliderRpmVal.textContent = `${rpm} RPM · ${formatNumber(speed, 1)} km/jam`;
    toggleWheelBtn.textContent = rpm > 0 ? "Roda berhenti (set 0 RPM)" : "Roda berputar";
  }

  function syncIncidentMap(incidentsMap) {
    currentIncidents = incidentsMap || {};
    const sortedIds = Object.keys(currentIncidents).sort((a, b) => {
      const tA = currentIncidents[a]?.createdAt || 0;
      const tB = currentIncidents[b]?.createdAt || 0;
      return tB - tA;
    });
    latestIncidentId = sortedIds[0] || null;
  }

  function renderDeviceSummary() {
    const nowMs = getServerNow();
    if (!deviceLoaded) {
      return;
    }

    loadingEl.classList.add("hidden");

    const incidentIds = Object.keys(currentIncidents || {});
    if (!currentDevice) {
      header.setDeviceStatus({ hasData: false, online: false, nowMs, lastSeen: null });
      badgeEl.classList.add("hidden");
      summaryEl.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      if (incidentIds.length > 0) {
        emptyMessageEl.textContent =
          `Perangkat /demo/devices/${DEVICE_ID} belum ada, namun terdapat ${incidentIds.length} kejadian di /demo/incidents (terbaru: ${latestIncidentId}).`;
      } else {
        emptyMessageEl.textContent =
          "Node /demo kosong. Pilih salah satu skenario atau kirim telemetri manual untuk memulai simulasi.";
      }
      return;
    }

    emptyEl.classList.add("hidden");
    summaryEl.classList.remove("hidden");

    const online = isDeviceOnline(currentDevice.lastSeen, nowMs);
    header.setDeviceStatus({
      hasData: true,
      online,
      nowMs,
      lastSeen: currentDevice.lastSeen,
    });

    const state = currentDevice.state || "NORMAL";
    badgeEl.classList.remove("hidden", "status-badge--normal", "status-badge--waspada", "status-badge--jatuh");
    badgeEl.textContent = state;
    if (state === "JATUH") {
      badgeEl.classList.add("status-badge--jatuh");
    } else if (state === "WASPADA") {
      badgeEl.classList.add("status-badge--waspada");
    } else {
      badgeEl.classList.add("status-badge--normal");
    }

    const latestIncident = latestIncidentId ? currentIncidents[latestIncidentId] : null;
    if (state === "JATUH" && latestIncident) {
      sumTiltEl.textContent = `${formatNumber(latestIncident.peakTiltDeg, 1)}°`;
      sumSpeedEl.textContent = `${formatNumber(latestIncident.speedKmhAtFall, 1)} km/jam`;
      sumRpmEl.textContent = `${latestIncident.rpmAtFall} RPM → 0 RPM`;
    } else {
      sumTiltEl.textContent = `${formatNumber(currentDevice.tiltDeg, 1)}°`;
      sumSpeedEl.textContent = `${formatNumber(currentDevice.speedKmh, 1)} km/jam`;
      sumRpmEl.textContent = `${currentDevice.rpm ?? 0} RPM`;
    }

    const engineLabel = currentDevice.engineOn ? "Mesin aktif" : "Mesin diputus";
    const buzzerMap = { OFF: "Buzzer siaga", INTERMITTENT: "Buzzer putus-putus", CONTINUOUS: "Buzzer kontinu" };
    const buzzerLabel = buzzerMap[currentDevice.buzzer] || currentDevice.buzzer || "-";
    sumActuatorEl.textContent = `${engineLabel} · ${buzzerLabel}`;

    sumIncidentsEl.textContent = latestIncidentId
      ? `${incidentIds.length} kejadian · terbaru ${latestIncidentId}`
      : `${incidentIds.length} kejadian`;

    sumSourceEl.textContent = `source: "${currentDevice.source || "simulasi"}" · lastSeen: ${formatWibTime(currentDevice.lastSeen)}`;
  }

  async function refreshDemoSnapshot() {
    const [deviceSnap, incidentsSnap] = await Promise.all([
      get(ref(db, DEMO_DEVICE_PATH)),
      get(ref(db, DEMO_INCIDENTS_PATH)),
    ]);
    deviceLoaded = true;
    currentDevice = deviceSnap.exists() ? deviceSnap.val() : null;
    syncIncidentMap(incidentsSnap.exists() ? incidentsSnap.val() : {});
    renderDeviceSummary();
  }

  async function runScenario(num) {
    clearError();
    const nowMs = getServerNow();
    setActiveScenario(num);

    try {
      if (num === 1) {
        const payload = buildDevicePayload({
          state: "NORMAL",
          tiltDeg: 4.2,
          rpm: 312,
          speedKmh: 32.4,
          engineOn: true,
          buzzer: "OFF",
          lastSeen: nowMs,
        });
        await writeDemo("Skenario 1", DEMO_DEVICE_PATH, payload, () =>
          set(ref(db, DEMO_DEVICE_PATH), payload)
        );
        await refreshDemoSnapshot();
        sliderTilt.value = "4.2";
        sliderRpm.value = "312";
        updateSliderLabels();
        showFeedback("Skenario 1 (Berkendara Normal) ditulis ke /demo.");
      } else if (num === 2) {
        const payload = buildDevicePayload({
          state: "WASPADA",
          tiltDeg: 52,
          rpm: 300,
          speedKmh: 30.0,
          engineOn: true,
          buzzer: "INTERMITTENT",
          lastSeen: nowMs,
        });
        await writeDemo("Skenario 2", DEMO_DEVICE_PATH, payload, () =>
          set(ref(db, DEMO_DEVICE_PATH), payload)
        );
        await refreshDemoSnapshot();
        sliderTilt.value = "52";
        sliderRpm.value = "300";
        updateSliderLabels();
        showFeedback("Skenario 2 (Belok Tajam / WASPADA) ditulis ke /demo.");
      } else if (num === 3) {
        const payload = buildDevicePayload({
          state: "NORMAL",
          tiltDeg: 70,
          rpm: 0,
          speedKmh: 0,
          engineOn: true,
          buzzer: "OFF",
          lastSeen: nowMs,
        });
        await writeDemo("Skenario 3", DEMO_DEVICE_PATH, payload, () =>
          set(ref(db, DEMO_DEVICE_PATH), payload)
        );
        await refreshDemoSnapshot();
        sliderTilt.value = "70";
        sliderRpm.value = "0";
        updateSliderLabels();
        showFeedback("Skenario 3 (Parkir Miring, roda diam → tetap NORMAL) ditulis ke /demo.");
      } else if (num === 4) {
        const devicePayload = buildDevicePayload({
          state: "JATUH",
          tiltDeg: 78.4,
          rpm: 0,
          speedKmh: 0,
          engineOn: false,
          buzzer: "CONTINUOUS",
          lastSeen: nowMs,
        });
        const incident = buildIncidentPayload({
          createdAt: nowMs,
          peakTiltDeg: 78.4,
          rpmAtFall: 270,
          speedKmhAtFall: 28.0,
        });
        const incidentPath = `${DEMO_INCIDENTS_PATH}/${incident.id}`;

        await writeDemo("Skenario 4 (device)", DEMO_DEVICE_PATH, devicePayload, () =>
          set(ref(db, DEMO_DEVICE_PATH), devicePayload)
        );
        await writeDemo("Skenario 4 (incident)", incidentPath, incident.data, () =>
          set(ref(db, incidentPath), incident.data)
        );
        await refreshDemoSnapshot();
        lastFallIncidentId = incident.id;
        sliderTilt.value = "78.4";
        sliderRpm.value = "0";
        updateSliderLabels();
        showFeedback(`Skenario 4 (JATUH) ditulis ke /demo dengan ID kejadian ${incident.id}.`);
      } else if (num === 5) {
        const offlineSeen = nowMs - 30000;
        if (currentDevice) {
          const patchPayload = { lastSeen: offlineSeen };
          await writeDemo("Skenario 5 (update)", DEMO_DEVICE_PATH, patchPayload, () =>
            update(ref(db, DEMO_DEVICE_PATH), patchPayload)
          );
        } else {
          const payload = buildDevicePayload({
            state: "NORMAL",
            tiltDeg: 4.2,
            rpm: 312,
            speedKmh: 32.4,
            engineOn: true,
            buzzer: "OFF",
            lastSeen: offlineSeen,
          });
          await writeDemo("Skenario 5 (seed)", DEMO_DEVICE_PATH, payload, () =>
            set(ref(db, DEMO_DEVICE_PATH), payload)
          );
        }
        await refreshDemoSnapshot();
        showFeedback("Skenario 5 (Perangkat Offline): lastSeen diubah menjadi 30 detik yang lalu.");
      } else if (num === 6) {
        const targetCreatedAt = nowMs;
        const reuseId = latestIncidentId || lastFallIncidentId;
        const targetId = reuseId || `${DEVICE_ID}-${targetCreatedAt}`;
        const targetPath = `${DEMO_INCIDENTS_PATH}/${targetId}`;
        const targetRef = ref(db, targetPath);

        const beforeSnap = await get(targetRef);
        const existedBefore = beforeSnap.exists();
        const statusBefore = existedBefore ? beforeSnap.val()?.handling?.status || null : null;
        const existingData = existedBefore ? beforeSnap.val() : null;

        const payload = existingData
          ? {
              deviceId: existingData.deviceId || DEVICE_ID,
              createdAt: existingData.createdAt || targetCreatedAt,
              peakTiltDeg: existingData.peakTiltDeg ?? 78.4,
              rpmAtFall: existingData.rpmAtFall ?? 270,
              speedKmhAtFall: existingData.speedKmhAtFall ?? 28.0,
              locationLabel: existingData.locationLabel || REGISTERED_LOCATION.locationLabel,
              source: "simulasi",
              handling: { status: "BARU", updatedAt: targetCreatedAt },
              call: { status: "pending", dryRun: false },
            }
          : buildIncidentPayload({
              createdAt: targetCreatedAt,
              peakTiltDeg: 78.4,
              rpmAtFall: 270,
              speedKmhAtFall: 28.0,
            }).data;

        let createdCount = 0;
        let rejectedCount = 0;
        let lastWriteError = null;

        for (let i = 0; i < 5; i += 1) {
          try {
            await set(targetRef, payload);
            createdCount += 1;
          } catch (err) {
            rejectedCount += 1;
            lastWriteError = err;
            logDemoWriteError(`Skenario 6 percobaan ${i + 1}/5`, targetPath, payload, err);
          }
        }

        const afterSnap = await get(targetRef);
        await refreshDemoSnapshot();

        if (!afterSnap.exists()) {
          const errCode = getErrorCode(lastWriteError);
          const errMsg = getErrorMessage(lastWriteError);
          showFeedback(
            `Penolakan terjadi saat node /${targetPath} tidak ada: ${createdCount} dibuat, ${rejectedCount} ditolak. Kode error: ${errCode} (${errMsg}).`,
            { variant: "error", title: `Gagal menjalankan Skenario 6 (${errCode})` }
          );
          showError(
            `Gagal menulis ke /${targetPath} (${errCode})`,
            `Node tidak tersimpan (${createdCount} dibuat, ${rejectedCount} ditolak). Pesan Firebase: ${errMsg}`
          );
          return;
        }

        const statusAfter = afterSnap.val()?.handling?.status || null;
        const revertedToBaru = existedBefore && statusBefore && statusBefore !== "BARU" && statusAfter === "BARU";

        if (revertedToBaru) {
          showFeedback(
            `Gagal verifikasi idempotensi (${targetId}): ${createdCount} dibuat, ${rejectedCount} ditolak, namun handling.status kembali ke BARU (sebelumnya ${statusBefore}).`,
            { variant: "error", title: "Status penanganan berubah ke BARU" }
          );
          return;
        }

        lastFallIncidentId = targetId;
        showFeedback(
          `ID ${targetId}: ${createdCount} dibuat, ${rejectedCount} ditolak. Node /${targetPath} terverifikasi ada dengan handling.status = ${statusAfter || "-"}.`
        );
      }
    } catch (err) {
      const errCode = getErrorCode(err);
      const errMsg = getErrorMessage(err);
      showFeedback(
        `Penulisan ke /demo gagal (${errCode}): ${errMsg}`,
        { variant: "error", title: `Gagal menjalankan Skenario ${num} (${errCode})` }
      );
      showError(
        `Penulisan simulasi gagal (${errCode})`,
        errMsg
      );
    }
  }

  async function sendManualTelemetry(mode) {
    clearError();
    setActiveScenario(null);
    const nowMs = getServerNow();
    const tiltDeg = Number(sliderTilt.value);
    const rpm = Number(sliderRpm.value);
    const speedKmh = estimateSpeedKmh(rpm);

    try {
      if (mode === "NORMAL") {
        const payload = buildDevicePayload({
          state: "NORMAL",
          tiltDeg,
          rpm,
          speedKmh,
          engineOn: true,
          buzzer: "OFF",
          lastSeen: nowMs,
        });
        await writeDemo("Manual NORMAL", DEMO_DEVICE_PATH, payload, () =>
          set(ref(db, DEMO_DEVICE_PATH), payload)
        );
        await refreshDemoSnapshot();
        showFeedback(`Telemetri manual NORMAL (${formatNumber(tiltDeg, 1)}°, ${rpm} RPM) dikirim ke /demo.`);
      } else if (mode === "WASPADA") {
        const payload = buildDevicePayload({
          state: "WASPADA",
          tiltDeg,
          rpm,
          speedKmh,
          engineOn: true,
          buzzer: "INTERMITTENT",
          lastSeen: nowMs,
        });
        await writeDemo("Manual WASPADA", DEMO_DEVICE_PATH, payload, () =>
          set(ref(db, DEMO_DEVICE_PATH), payload)
        );
        await refreshDemoSnapshot();
        showFeedback(`Simulasi WASPADA (${formatNumber(tiltDeg, 1)}°, ${rpm} RPM) dikirim ke /demo.`);
      } else if (mode === "JATUH") {
        const devicePayload = buildDevicePayload({
          state: "JATUH",
          tiltDeg,
          rpm: 0,
          speedKmh: 0,
          engineOn: false,
          buzzer: "CONTINUOUS",
          lastSeen: nowMs,
        });
        const incident = buildIncidentPayload({
          createdAt: nowMs,
          peakTiltDeg: tiltDeg,
          rpmAtFall: rpm,
          speedKmhAtFall: speedKmh,
        });
        const incidentPath = `${DEMO_INCIDENTS_PATH}/${incident.id}`;

        await writeDemo("Manual JATUH (device)", DEMO_DEVICE_PATH, devicePayload, () =>
          set(ref(db, DEMO_DEVICE_PATH), devicePayload)
        );
        await writeDemo("Manual JATUH (incident)", incidentPath, incident.data, () =>
          set(ref(db, incidentPath), incident.data)
        );
        await refreshDemoSnapshot();
        lastFallIncidentId = incident.id;
        sliderRpm.value = "0";
        updateSliderLabels();
        showFeedback(
          `Simulasi JATUH dikirim ke /demo (ID ${incident.id}, puncak ${formatNumber(tiltDeg, 1)}°, sebelum jatuh ${rpm} RPM).`
        );
      }
    } catch (err) {
      const errCode = getErrorCode(err);
      const errMsg = getErrorMessage(err);
      showFeedback(
        `Gagal mengirim telemetri manual (${errCode}): ${errMsg}`,
        { variant: "error", title: `Gagal mengirim telemetri (${errCode})` }
      );
      showError(
        `Gagal mengirim telemetri manual (${errCode})`,
        errMsg
      );
    }
  }

  scenarioButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      runScenario(Number(btn.dataset.scenario));
    });
  });

  sliderTilt.addEventListener("input", updateSliderLabels);
  sliderRpm.addEventListener("input", updateSliderLabels);

  toggleWheelBtn.addEventListener("click", () => {
    const currentRpm = Number(sliderRpm.value);
    sliderRpm.value = currentRpm > 0 ? "0" : String(lastNonZeroRpm || 300);
    updateSliderLabels();
  });

  sendNormalBtn.addEventListener("click", () => sendManualTelemetry("NORMAL"));
  sendWaspadaBtn.addEventListener("click", () => sendManualTelemetry("WASPADA"));
  sendJatuhBtn.addEventListener("click", () => sendManualTelemetry("JATUH"));

  resetBtn.addEventListener("click", () => {
    openConfirmModal({
      title: "Reset data simulasi?",
      message: "Seluruh data pada jalur /demo akan dihapus. Data perangkat nyata tidak tersentuh.",
      confirmLabel: "Ya, Reset /demo",
      danger: true,
      onConfirm: async () => {
        await writeDemo("Reset simulasi", "demo", null, () => remove(ref(db, "demo")));
        await refreshDemoSnapshot();
        setActiveScenario(null);
        lastFallIncidentId = null;
        showFeedback("Simulasi berhasil direset. Node /demo telah dihapus.");
      },
    });
  });

  updateSliderLabels();

  const unsubs = [];
  unsubs.push(
    subscribeServerTime((offset) => {
      serverOffsetMs = offset;
      renderDeviceSummary();
    })
  );
  unsubs.push(
    subscribeConnection((connected) => {
      header.setConnected(connected);
    })
  );
  unsubs.push(
    onValue(
      ref(db, DEMO_DEVICE_PATH),
      (snapshot) => {
        deviceLoaded = true;
        currentDevice = snapshot.exists() ? snapshot.val() : null;
        renderDeviceSummary();
      },
      (err) => {
        loadingEl.classList.add("hidden");
        console.error("[uji] Gagal membaca /demo/devices", {
          code: getErrorCode(err),
          message: getErrorMessage(err),
          path: DEMO_DEVICE_PATH,
          error: err,
        });
        showError(`Gagal membaca /${DEMO_DEVICE_PATH} (${getErrorCode(err)})`, getErrorMessage(err));
      }
    )
  );
  unsubs.push(
    onValue(
      ref(db, DEMO_INCIDENTS_PATH),
      (snapshot) => {
        syncIncidentMap(snapshot.exists() ? snapshot.val() : {});
        renderDeviceSummary();
      },
      (err) => {
        console.error("[uji] Gagal membaca /demo/incidents", {
          code: getErrorCode(err),
          message: getErrorMessage(err),
          path: DEMO_INCIDENTS_PATH,
          error: err,
        });
        showError(`Gagal membaca /${DEMO_INCIDENTS_PATH} (${getErrorCode(err)})`, getErrorMessage(err));
      }
    )
  );

  const clockTimer = window.setInterval(renderDeviceSummary, 1000);

  window.addEventListener("beforeunload", () => {
    window.clearInterval(clockTimer);
    unsubs.forEach((fn) => fn());
  });
}

guardPage(["tim"], startSimulatorPage);
