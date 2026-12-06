import { onValue, ref, serverTimestamp, update } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { db } from "./firebase-client.js";
import { guardPage } from "./auth-guard.js";
import {
  CALL_STATUS_INFO,
  DEVICE_ID,
  HANDLING_LABELS,
  formatNumber,
  formatRegisteredLocation,
  formatRelativeTime,
  formatWibDateTime,
  formatWibTime,
  getDataPaths,
  getInitialSource,
  initDashboardHeader,
  isDeviceOnline,
  openConfirmModal,
  renderCallPanel,
  renderHandlingStepper,
  subscribeConnection,
  subscribeServerTime,
} from "./dashboard-common.js";

const NORMAL_TITLE = "Panel Petugas — Monitor Jatuh Motor";
const ALERT_TITLE = "(!) KEJADIAN BARU — Panel Petugas";

const NEXT_STEP_MAP = {
  BARU: { next: "DITERIMA", label: "Terima Kejadian", confirm: false },
  DITERIMA: { next: "MENUJU_LOKASI", label: "Menuju Lokasi", confirm: false },
  MENUJU_LOKASI: { next: "DI_LOKASI", label: "Tiba di Lokasi", confirm: false },
  DI_LOKASI: { next: "SELESAI", label: "Selesai (Konfirmasi)", confirm: true },
};

function startPetugasPage({ profile }) {
  const headerEl = document.getElementById("app-header");
  const disconnectBannerEl = document.getElementById("disconnect-banner");
  const errorBox = document.getElementById("petugas-error-box");
  const errorTitle = document.getElementById("petugas-error-title");
  const errorMessage = document.getElementById("petugas-error-message");

  const mobileTabQueue = document.getElementById("mobile-tab-queue");
  const mobileTabDetail = document.getElementById("mobile-tab-detail");
  const mobileActiveCount = document.getElementById("mobile-active-count");
  const paneQueue = document.getElementById("pane-queue");
  const paneDetail = document.getElementById("pane-detail");

  const tabAktif = document.getElementById("tab-aktif");
  const tabRiwayat = document.getElementById("tab-riwayat");
  const countAktifEl = document.getElementById("count-aktif");
  const countRiwayatEl = document.getElementById("count-riwayat");

  const queueLoading = document.getElementById("queue-loading");
  const queueEmpty = document.getElementById("queue-empty");
  const queueEmptyTitle = document.getElementById("queue-empty-title");
  const queueEmptyMessage = document.getElementById("queue-empty-message");
  const queueList = document.getElementById("queue-list");

  const detailLoading = document.getElementById("detail-loading");
  const detailEmpty = document.getElementById("detail-empty");
  const detailEmptyMessage = document.getElementById("detail-empty-message");
  const detailContent = document.getElementById("detail-content");
  const detailSummaryCard = document.getElementById("detail-summary-card");
  const detailStatusEyebrow = document.getElementById("detail-status-eyebrow");
  const detailHeading = document.getElementById("detail-heading");
  const detailStateBadge = document.getElementById("detail-state-badge");
  const detailTime = document.getElementById("detail-time");
  const detailDevice = document.getElementById("detail-device");
  const detailTilt = document.getElementById("detail-tilt");
  const detailSpeed = document.getElementById("detail-speed");
  const detailRpm = document.getElementById("detail-rpm");
  const detailLocLabel = document.getElementById("detail-location-label");
  const detailLocCoords = document.getElementById("detail-location-coords");
  const detailCallPanel = document.getElementById("detail-call-panel");
  const detailStepper = document.getElementById("detail-stepper");
  const advanceBtn = document.getElementById("btn-advance-handling");
  const handlingNoteEl = document.getElementById("handling-helper-note");

  let currentSource = getInitialSource();
  let serverOffsetMs = 0;
  let devicesMap = {};
  let incidentsMap = {};
  let incidentsLoaded = false;
  let activeQueueTab = "aktif";
  let mobileView = "queue";
  let selectedId = null;

  let initialSnapshotHandled = false;
  const knownIncidentIds = new Set();
  let hasUnreadBaru = false;
  let titleBlinkOn = false;
  let unsubData = [];

  const header = initDashboardHeader({
    containerEl: headerEl,
    disconnectBannerEl,
    pageTitle: "PANEL PETUGAS",
    activePage: "petugas",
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
          : "Terjadi kesalahan saat membaca atau menulis data Firebase.";
    errorTitle.textContent = `${title}${code}`;
    errorMessage.textContent = msg;
    errorBox.classList.remove("hidden");
  }

  function clearError() {
    errorBox.classList.add("hidden");
  }

  function updateMobilePane() {
    const showQueue = mobileView === "queue";
    paneQueue.classList.toggle("is-mobile-hidden", !showQueue);
    paneDetail.classList.toggle("is-mobile-hidden", showQueue);

    mobileTabQueue.classList.toggle("btn-primary", showQueue);
    mobileTabQueue.setAttribute("aria-selected", String(showQueue));
    mobileTabDetail.classList.toggle("btn-primary", !showQueue);
    mobileTabDetail.setAttribute("aria-selected", String(!showQueue));
  }

  function getSortedLists() {
    const entries = Object.entries(incidentsMap || {})
      .filter(([, item]) => item && typeof item === "object")
      .sort(([, a], [, b]) => (b.createdAt || 0) - (a.createdAt || 0));

    const aktif = [];
    const riwayat = [];
    entries.forEach(([id, item]) => {
      const status = item.handling && item.handling.status ? item.handling.status : "BARU";
      if (status === "SELESAI") {
        riwayat.push([id, item]);
      } else {
        aktif.push([id, item]);
      }
    });

    return { aktif, riwayat };
  }

  function renderHeaderDevice() {
    const nowMs = getServerNow();
    const device = devicesMap ? devicesMap[DEVICE_ID] : null;
    if (!device) {
      header.setDeviceStatus({ hasData: false, online: false, nowMs, lastSeen: null });
      return;
    }
    header.setDeviceStatus({
      hasData: true,
      online: isDeviceOnline(device.lastSeen, nowMs),
      nowMs,
      lastSeen: device.lastSeen,
    });
  }

  function renderQueue() {
    renderHeaderDevice();

    if (!incidentsLoaded) {
      return;
    }

    queueLoading.classList.add("hidden");

    const { aktif, riwayat } = getSortedLists();
    countAktifEl.textContent = String(aktif.length);
    countRiwayatEl.textContent = String(riwayat.length);
    mobileActiveCount.textContent = String(aktif.length);

    hasUnreadBaru = aktif.some(([, item]) => (item.handling?.status || "BARU") === "BARU");
    if (!hasUnreadBaru) {
      document.title = NORMAL_TITLE;
      titleBlinkOn = false;
    }

    const visibleList = activeQueueTab === "aktif" ? aktif : riwayat;

    tabAktif.classList.toggle("btn-primary", activeQueueTab === "aktif");
    tabAktif.setAttribute("aria-selected", String(activeQueueTab === "aktif"));
    tabRiwayat.classList.toggle("btn-primary", activeQueueTab === "riwayat");
    tabRiwayat.setAttribute("aria-selected", String(activeQueueTab === "riwayat"));

    if (!selectedId || !incidentsMap[selectedId]) {
      selectedId = visibleList[0] ? visibleList[0][0] : aktif[0]?.[0] || riwayat[0]?.[0] || null;
    }

    queueList.innerHTML = "";
    if (visibleList.length === 0) {
      queueList.classList.add("hidden");
      queueEmpty.classList.remove("hidden");
      if (activeQueueTab === "aktif") {
        queueEmptyTitle.textContent = "Tidak ada kejadian aktif saat ini";
        queueEmptyMessage.textContent =
          currentSource === "simulasi"
            ? "Data simulasi kosong atau semua kejadian telah selesai ditangani."
            : "Seluruh perangkat dalam kondisi normal atau kejadian telah selesai ditangani.";
      } else {
        queueEmptyTitle.textContent = "Belum ada riwayat kejadian";
        queueEmptyMessage.textContent = "Kejadian berstatus SELESAI akan muncul di sini.";
      }
      renderDetail();
      return;
    }

    queueEmpty.classList.add("hidden");
    queueList.classList.remove("hidden");

    const nowMs = getServerNow();
    visibleList.forEach(([id, item]) => {
      const status = item.handling && item.handling.status ? item.handling.status : "BARU";
      const callStatus = item.call && item.call.status ? item.call.status : "pending";
      const callLabel = (CALL_STATUS_INFO[callStatus] || CALL_STATUS_INFO.pending).text;

      const card = document.createElement("button");
      card.type = "button";
      card.className = "queue-card";
      if (id === selectedId) {
        card.classList.add("is-selected");
      }
      if (status === "BARU") {
        card.classList.add("is-baru");
      } else if (status === "SELESAI") {
        card.classList.add("is-selesai");
      }

      const topRow = document.createElement("div");
      topRow.className = "queue-card-top";

      const statusSpan = document.createElement("span");
      statusSpan.className = "queue-card-status";
      statusSpan.textContent = status === "BARU" ? "BARU · BELUM DITANGANI" : HANDLING_LABELS[status] || status;

      const relSpan = document.createElement("span");
      relSpan.className = "meta-text mono";
      relSpan.textContent = formatRelativeTime(item.createdAt, nowMs);

      topRow.append(statusSpan, relSpan);

      const devEl = document.createElement("div");
      devEl.className = "state-title";
      devEl.textContent = `${item.deviceId || DEVICE_ID}`;

      const timeEl = document.createElement("div");
      timeEl.className = "meta-text mono";
      timeEl.textContent = `${formatWibTime(item.createdAt)} · ${id}`;

      const metricEl = document.createElement("div");
      metricEl.className = "state-message mono";
      metricEl.textContent = `Puncak: ${formatNumber(item.peakTiltDeg, 1)}° · Roda: ${formatNumber(item.speedKmhAtFall, 1)} km/jam`;

      const callEl = document.createElement("div");
      callEl.className = "meta-text";
      callEl.textContent = `Panggilan: ${callLabel}`;

      card.append(topRow, devEl, timeEl, metricEl, callEl);
      card.addEventListener("click", () => {
        selectedId = id;
        mobileView = "detail";
        updateMobilePane();
        renderQueue();
      });

      queueList.appendChild(card);
    });

    renderDetail();
  }

  function renderDetail() {
    if (!incidentsLoaded) {
      return;
    }

    detailLoading.classList.add("hidden");
    const incident = selectedId ? incidentsMap[selectedId] : null;

    if (!incident) {
      detailContent.classList.add("hidden");
      detailEmpty.classList.remove("hidden");
      detailEmptyMessage.textContent =
        currentSource === "simulasi"
          ? "Node simulasi /demo/incidents kosong. Jalankan skenario jatuh di /uji untuk menguji alur petugas."
          : "Belum ada kejadian jatuh yang tercatat pada sumber data ini.";
      return;
    }

    detailEmpty.classList.add("hidden");
    detailContent.classList.remove("hidden");

    const handling = incident.handling || { status: "BARU" };
    const status = handling.status || "BARU";

    detailSummaryCard.classList.remove("surface-card--jatuh", "surface-card--normal", "surface-card--waspada");
    detailStateBadge.classList.remove("status-badge--jatuh", "status-badge--normal", "status-badge--waspada");

    if (status === "SELESAI") {
      detailSummaryCard.classList.add("surface-card--normal");
      detailStateBadge.classList.add("status-badge--normal");
      detailStateBadge.textContent = "SELESAI";
      detailStatusEyebrow.textContent = "KEJADIAN SELESAI DITANGANI";
    } else if (status === "BARU") {
      detailSummaryCard.classList.add("surface-card--jatuh");
      detailStateBadge.classList.add("status-badge--jatuh");
      detailStateBadge.textContent = "BARU";
      detailStatusEyebrow.textContent = "KEJADIAN TERPILIH · BELUM DITANGANI";
    } else {
      detailSummaryCard.classList.add("surface-card--waspada");
      detailStateBadge.classList.add("status-badge--waspada");
      detailStateBadge.textContent = HANDLING_LABELS[status] || status;
      detailStatusEyebrow.textContent = "KEJADIAN DALAM PENANGANAN";
    }

    detailHeading.textContent = selectedId;
    detailTime.textContent = formatWibDateTime(incident.createdAt);
    detailDevice.textContent = `Perangkat: ${incident.deviceId || DEVICE_ID}`;
    detailTilt.textContent = `${formatNumber(incident.peakTiltDeg, 1)}°`;
    detailSpeed.textContent = `${formatNumber(incident.speedKmhAtFall, 1)} km/jam`;
    detailRpm.textContent = `${incident.rpmAtFall ?? 0} RPM → 0 RPM`;

    const deviceInfo = devicesMap ? devicesMap[incident.deviceId || DEVICE_ID] : null;
    const loc = formatRegisteredLocation(incident, deviceInfo);
    detailLocLabel.textContent = loc.label;
    detailLocCoords.textContent = loc.coordsText;

    renderCallPanel(detailCallPanel, incident.call || null);
    renderHandlingStepper(detailStepper, handling);

    const nextStep = NEXT_STEP_MAP[status];
    if (!nextStep) {
      advanceBtn.classList.add("hidden");
      handlingNoteEl.textContent = "Penanganan sudah selesai. Tidak ada langkah lanjutan.";
      return;
    }

    advanceBtn.classList.remove("hidden");
    advanceBtn.textContent = nextStep.label;

    const roleAllowed =
      currentSource === "simulasi"
        ? profile.role === "petugas" || profile.role === "tim"
        : profile.role === "petugas";

    if (!roleAllowed) {
      advanceBtn.disabled = true;
      handlingNoteEl.textContent =
        "Mode perangkat nyata: hanya akun peran petugas yang diizinkan aturan Firebase mengubah status penanganan.";
      return;
    }

    if (!profile.name || !profile.name.trim()) {
      advanceBtn.disabled = true;
      handlingNoteEl.textContent =
        "Field /users/{uid}/name akun ini belum diisi di Firebase sehingga pembaruan status tidak dapat dicatat.";
      return;
    }

    advanceBtn.disabled = false;
    handlingNoteEl.textContent = nextStep.confirm
      ? `Langkah terakhir meminta konfirmasi modal. Dicatat atas nama: ${profile.name}.`
      : `Maju satu langkah ke ${HANDLING_LABELS[nextStep.next]}. Dicatat atas nama: ${profile.name}.`;
  }

  async function commitHandlingAdvance(incidentId, nextStatus) {
    clearError();
    const { incidentsPath } = getDataPaths(currentSource);
    const targetPath = `${incidentsPath}/${incidentId}/handling`;
    const payload = {
      status: nextStatus,
      updatedAt: serverTimestamp(),
      updatedBy: profile.name,
    };

    try {
      await update(ref(db, targetPath), payload);
    } catch (err) {
      console.error("[petugas] Gagal memperbarui status penanganan", {
        code: err?.code || "UNKNOWN",
        message: err?.message || String(err),
        path: targetPath,
        payload,
        error: err,
      });
      showError("Gagal memperbarui status penanganan", err);
      throw err;
    }
  }

  advanceBtn.addEventListener("click", async () => {
    const incident = selectedId ? incidentsMap[selectedId] : null;
    if (!incident) return;
    const status = incident.handling?.status || "BARU";
    const nextStep = NEXT_STEP_MAP[status];
    if (!nextStep) return;

    const targetId = selectedId;
    if (nextStep.confirm) {
      openConfirmModal({
        title: "Konfirmasi penanganan selesai?",
        message: `Kejadian ${targetId} akan ditandai SELESAI atas nama ${profile.name}. Status tidak dapat dimundurkan.`,
        confirmLabel: "Ya, Tandai SELESAI",
        danger: false,
        onConfirm: () => commitHandlingAdvance(targetId, nextStep.next),
      });
      return;
    }

    advanceBtn.disabled = true;
    try {
      await commitHandlingAdvance(targetId, nextStep.next);
    } catch {
      // Kesalahan sudah ditampilkan oleh commitHandlingAdvance.
    } finally {
      renderDetail();
    }
  });

  tabAktif.addEventListener("click", () => {
    activeQueueTab = "aktif";
    selectedId = null;
    renderQueue();
  });

  tabRiwayat.addEventListener("click", () => {
    activeQueueTab = "riwayat";
    selectedId = null;
    renderQueue();
  });

  mobileTabQueue.addEventListener("click", () => {
    mobileView = "queue";
    updateMobilePane();
  });

  mobileTabDetail.addEventListener("click", () => {
    mobileView = "detail";
    updateMobilePane();
  });

  function detachSourceListeners() {
    unsubData.forEach((fn) => fn());
    unsubData = [];
  }

  function attachSourceListeners() {
    detachSourceListeners();
    clearError();

    devicesMap = {};
    incidentsMap = {};
    incidentsLoaded = false;
    initialSnapshotHandled = false;
    knownIncidentIds.clear();
    selectedId = null;
    hasUnreadBaru = false;
    document.title = NORMAL_TITLE;

    queueLoading.classList.remove("hidden");
    queueEmpty.classList.add("hidden");
    queueList.classList.add("hidden");
    detailLoading.classList.remove("hidden");
    detailEmpty.classList.add("hidden");
    detailContent.classList.add("hidden");

    const { devicesPath, incidentsPath } = getDataPaths(currentSource);

    unsubData.push(
      onValue(
        ref(db, devicesPath),
        (snapshot) => {
          devicesMap = snapshot.exists() ? snapshot.val() : {};
          renderHeaderDevice();
          renderDetail();
        },
        (err) => {
          console.error("[petugas] Gagal membaca perangkat", {
            path: devicesPath,
            code: err?.code,
            message: err?.message,
            error: err,
          });
          showError(`Gagal membaca /${devicesPath}`, err);
        }
      )
    );

    unsubData.push(
      onValue(
        ref(db, incidentsPath),
        (snapshot) => {
          const nextMap = snapshot.exists() ? snapshot.val() : {};
          const nextIds = Object.keys(nextMap);

          if (initialSnapshotHandled) {
            const hasBrandNewBaru = nextIds.some((id) => {
              if (knownIncidentIds.has(id)) return false;
              const status = nextMap[id]?.handling?.status || "BARU";
              return status === "BARU";
            });
            if (hasBrandNewBaru) {
              header.sound.playAlert();
            }
          }

          knownIncidentIds.clear();
          nextIds.forEach((id) => knownIncidentIds.add(id));
          initialSnapshotHandled = true;
          incidentsLoaded = true;
          incidentsMap = nextMap;
          renderQueue();
        },
        (err) => {
          incidentsLoaded = true;
          queueLoading.classList.add("hidden");
          detailLoading.classList.add("hidden");
          console.error("[petugas] Gagal membaca kejadian", {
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
      renderQueue();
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

  const uiTimer = window.setInterval(() => {
    renderHeaderDevice();
    if (hasUnreadBaru) {
      titleBlinkOn = !titleBlinkOn;
      document.title = titleBlinkOn ? ALERT_TITLE : NORMAL_TITLE;
    }
  }, 1000);

  updateMobilePane();
  attachSourceListeners();

  window.addEventListener("beforeunload", () => {
    window.clearInterval(uiTimer);
    detachSourceListeners();
    unsubServer();
    unsubConn();
    document.title = NORMAL_TITLE;
  });
}

guardPage(["petugas", "tim"], startPetugasPage);
