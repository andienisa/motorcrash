import { onValue, ref, remove, set, update } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { db } from "./firebase-client.js";
import { guardPage } from "./auth-guard.js";
import {
  DEFAULT_DEVICE_CONFIG,
  DEVICE_ID,
  formatNumber,
  formatWibTime,
  initDashboardHeader,
  isDeviceOnline,
  isPermissionDeniedError,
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

function startSimulatorPage({ profile }) {
  const headerEl = document.getElementById("app-header");
  const disconnectBannerEl = document.getElementById("disconnect-banner");
  const errorBox = document.getElementById("uji-error-box");
  const errorTitle = document.getElementById("uji-error-title");
  const errorMessage = document.getElementById("uji-error-message");
  const feedbackBox = document.getElementById("uji-feedback");
  const feedbackMessage = document.getElementById("uji-feedback-message");

  const loadingEl = document.getElementById("uji-loading-state");
  const emptyEl = document.getElementById("uji-empty-state");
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
  let activeScenario = null;
  let deviceLoaded = false;

  const getServerNow = () => Date.now() + serverOffsetMs;

  function showFeedback(message) {
    feedbackMessage.textContent = message;
    feedbackBox.classList.remove("hidden");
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
    activeScenario = scenarioNum;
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

  async function runScenario(num) {
    clearError();
    const nowMs = getServerNow();
    setActiveScenario(num);

    try {
      if (num === 1) {
        await set(
          ref(db, DEMO_DEVICE_PATH),
          buildDevicePayload({
            state: "NORMAL",
            tiltDeg: 4.2,
            rpm: 312,
            speedKmh: 32.4,
            engineOn: true,
            buzzer: "OFF",
            lastSeen: nowMs,
          })
        );
        sliderTilt.value = "4.2";
        sliderRpm.value = "312";
        updateSliderLabels();
        showFeedback("Skenario 1 (Berkendara Normal) ditulis ke /demo.");
      } else if (num === 2) {
        await set(
          ref(db, DEMO_DEVICE_PATH),
          buildDevicePayload({
            state: "WASPADA",
            tiltDeg: 52,
            rpm: 300,
            speedKmh: 30.0,
            engineOn: true,
            buzzer: "INTERMITTENT",
            lastSeen: nowMs,
          })
        );
        sliderTilt.value = "52";
        sliderRpm.value = "300";
        updateSliderLabels();
        showFeedback("Skenario 2 (Belok Tajam / WASPADA) ditulis ke /demo.");
      } else if (num === 3) {
        await set(
          ref(db, DEMO_DEVICE_PATH),
          buildDevicePayload({
            state: "NORMAL",
            tiltDeg: 70,
            rpm: 0,
            speedKmh: 0,
            engineOn: true,
            buzzer: "OFF",
            lastSeen: nowMs,
          })
        );
        sliderTilt.value = "70";
        sliderRpm.value = "0";
        updateSliderLabels();
        showFeedback("Skenario 3 (Parkir Miring, roda diam → tetap NORMAL) ditulis ke /demo.");
      } else if (num === 4) {
        const incident = buildIncidentPayload({
          createdAt: nowMs,
          peakTiltDeg: 78.4,
          rpmAtFall: 270,
          speedKmhAtFall: 28.0,
        });
        await set(
          ref(db, DEMO_DEVICE_PATH),
          buildDevicePayload({
            state: "JATUH",
            tiltDeg: 78.4,
            rpm: 0,
            speedKmh: 0,
            engineOn: false,
            buzzer: "CONTINUOUS",
            lastSeen: nowMs,
          })
        );
        await set(ref(db, `${DEMO_INCIDENTS_PATH}/${incident.id}`), incident.data);
        lastFallIncidentId = incident.id;
        sliderTilt.value = "78.4";
        sliderRpm.value = "0";
        updateSliderLabels();
        showFeedback(`Skenario 4 (JATUH) ditulis ke /demo dengan ID kejadian ${incident.id}.`);
      } else if (num === 5) {
        const offlineSeen = nowMs - 30000;
        if (currentDevice) {
          await update(ref(db, DEMO_DEVICE_PATH), { lastSeen: offlineSeen });
        } else {
          await set(
            ref(db, DEMO_DEVICE_PATH),
            buildDevicePayload({
              state: "NORMAL",
              tiltDeg: 4.2,
              rpm: 312,
              speedKmh: 32.4,
              engineOn: true,
              buzzer: "OFF",
              lastSeen: offlineSeen,
            })
          );
        }
        showFeedback("Skenario 5 (Perangkat Offline): lastSeen diubah menjadi 30 detik yang lalu.");
      } else if (num === 6) {
        const targetCreatedAt = nowMs;
        const reuseId = latestIncidentId || lastFallIncidentId;
        const targetId = reuseId || `${DEVICE_ID}-${targetCreatedAt}`;
        const existing = reuseId ? currentIncidents[reuseId] : null;

        const payload = existing
          ? {
              deviceId: existing.deviceId || DEVICE_ID,
              createdAt: existing.createdAt || targetCreatedAt,
              peakTiltDeg: existing.peakTiltDeg ?? 78.4,
              rpmAtFall: existing.rpmAtFall ?? 270,
              speedKmhAtFall: existing.speedKmhAtFall ?? 28.0,
              locationLabel: existing.locationLabel || REGISTERED_LOCATION.locationLabel,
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
        let rejectedDuplicateCount = 0;

        for (let i = 0; i < 5; i += 1) {
          try {
            await set(ref(db, `${DEMO_INCIDENTS_PATH}/${targetId}`), payload);
            createdCount += 1;
          } catch (err) {
            if (isPermissionDeniedError(err)) {
              rejectedDuplicateCount += 1;
            } else {
              throw err;
            }
          }
        }

        lastFallIncidentId = targetId;
        showFeedback(
          `Skenario 6 (Kirim Ulang 5x ke ${targetId}): ${createdCount} dibuat, ${rejectedDuplicateCount} ditolak aturan Firebase karena ID sudah ada (berhasil, tanpa duplikasi).`
        );
      }
    } catch (err) {
      showError(
        "Penulisan simulasi ditolak atau gagal",
        err && err.message ? err.message : "Periksa koneksi atau aturan Firebase."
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
        await set(
          ref(db, DEMO_DEVICE_PATH),
          buildDevicePayload({
            state: "NORMAL",
            tiltDeg,
            rpm,
            speedKmh,
            engineOn: true,
            buzzer: "OFF",
            lastSeen: nowMs,
          })
        );
        showFeedback(`Telemetri manual NORMAL (${formatNumber(tiltDeg, 1)}°, ${rpm} RPM) dikirim ke /demo.`);
      } else if (mode === "WASPADA") {
        await set(
          ref(db, DEMO_DEVICE_PATH),
          buildDevicePayload({
            state: "WASPADA",
            tiltDeg,
            rpm,
            speedKmh,
            engineOn: true,
            buzzer: "INTERMITTENT",
            lastSeen: nowMs,
          })
        );
        showFeedback(`Simulasi WASPADA (${formatNumber(tiltDeg, 1)}°, ${rpm} RPM) dikirim ke /demo.`);
      } else if (mode === "JATUH") {
        const incident = buildIncidentPayload({
          createdAt: nowMs,
          peakTiltDeg: tiltDeg,
          rpmAtFall: rpm,
          speedKmhAtFall: speedKmh,
        });
        await set(
          ref(db, DEMO_DEVICE_PATH),
          buildDevicePayload({
            state: "JATUH",
            tiltDeg,
            rpm: 0,
            speedKmh: 0,
            engineOn: false,
            buzzer: "CONTINUOUS",
            lastSeen: nowMs,
          })
        );
        await set(ref(db, `${DEMO_INCIDENTS_PATH}/${incident.id}`), incident.data);
        lastFallIncidentId = incident.id;
        sliderRpm.value = "0";
        updateSliderLabels();
        showFeedback(
          `Simulasi JATUH dikirim ke /demo (ID ${incident.id}, puncak ${formatNumber(tiltDeg, 1)}°, sebelum jatuh ${rpm} RPM).`
        );
      }
    } catch (err) {
      showError(
        "Gagal mengirim telemetri manual",
        err && err.message ? err.message : "Periksa koneksi atau aturan Firebase."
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
        await remove(ref(db, "demo"));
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
        showError("Gagal membaca /demo/devices", err ? err.message : "Izin ditolak.");
      }
    )
  );
  unsubs.push(
    onValue(
      ref(db, DEMO_INCIDENTS_PATH),
      (snapshot) => {
        currentIncidents = snapshot.exists() ? snapshot.val() : {};
        const sortedIds = Object.keys(currentIncidents).sort((a, b) => {
          const tA = currentIncidents[a]?.createdAt || 0;
          const tB = currentIncidents[b]?.createdAt || 0;
          return tB - tA;
        });
        latestIncidentId = sortedIds[0] || null;
        renderDeviceSummary();
      },
      (err) => {
        showError("Gagal membaca /demo/incidents", err ? err.message : "Izin ditolak.");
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
