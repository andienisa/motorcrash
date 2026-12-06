import { requireRole } from "./auth-guard.js";
import {
  DEFAULT_LOCATION,
  DEFAULT_RIDER,
  DEVICE_ID,
  HANDLING_LABELS,
  HANDLING_STEPS,
  NEXT_HANDLING_ACTION,
  buildSyncedDryRunCall,
  createLocationMap,
  formatDuration,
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
const petugasContent = document.getElementById("petugas-content");

const bannerOffline = document.getElementById("banner-offline");
const bannerTimReadonly = document.getElementById("banner-tim-readonly");
const btnNotifyPerm = document.getElementById("btn-notify-perm");

const hdrLiveDot = document.getElementById("hdr-live-dot");
const hdrActiveSummary = document.getElementById("hdr-active-summary");
const hdrClock = document.getElementById("hdr-clock");

const mobileTabQueue = document.getElementById("mobile-tab-queue");
const mobileTabDetail = document.getElementById("mobile-tab-detail");
const paneQueue = document.getElementById("pane-queue");
const paneDetail = document.getElementById("pane-detail");

const tabQueueActive = document.getElementById("tab-queue-active");
const tabQueueHistory = document.getElementById("tab-queue-history");
const queueEmpty = document.getElementById("queue-empty");
const queueList = document.getElementById("queue-list");

const detailEmpty = document.getElementById("detail-empty");
const detailBody = document.getElementById("detail-body");
const detailAlertCard = document.getElementById("detail-alert-card");
const detailKicker = document.getElementById("detail-kicker");
const detailIncidentId = document.getElementById("detail-incident-id");
const detailStopwatch = document.getElementById("detail-stopwatch");
const detailSummaryLine = document.getElementById("detail-summary-line");

const detailLocAge = document.getElementById("detail-loc-age");
const detailLocLabel = document.getElementById("detail-loc-label");
const detailLocCoords = document.getElementById("detail-loc-coords");
const btnDetailCopy = document.getElementById("btn-detail-copy");
const btnDetailMaps = document.getElementById("btn-detail-maps");
const mapController = createLocationMap(
  document.getElementById("petugas-map"),
  document.getElementById("petugas-map-empty")
);

const cardRiderProfile = document.getElementById("card-rider-profile");
const riderName = document.getElementById("rider-name");
const riderPlate = document.getElementById("rider-plate");
const riderDevice = document.getElementById("rider-device");

const detailCallSid = document.getElementById("detail-call-sid");
const detailCallTitle = document.getElementById("detail-call-title");
const detailCallDesc = document.getElementById("detail-call-desc");
const detailCallStep1 = document.getElementById("detail-call-step-1");
const detailCallStep2 = document.getElementById("detail-call-step-2");
const detailCallStep3 = document.getElementById("detail-call-step-3");
const callActionButtons = document.getElementById("call-action-buttons");

const petugasStepper = document.getElementById("petugas-stepper");
const handlingActionButtons = document.getElementById("handling-action-buttons");
const handlingWriteFeedback = document.getElementById("handling-write-feedback");
const handlingLogList = document.getElementById("handling-log-list");

const confirmSelesaiDialog = document.getElementById("dialog-confirm-selesai");
const dialogSelesaiDesc = document.getElementById("dialog-selesai-desc");

const baseDocTitle = document.title;

let servicesRef = null;
let headerCtrl = null;
let currentRole = null;
let actorName = "Petugas";
let serverOffsetMs = 0;
let currentDevice = null;
let allIncidents = [];
let queueFilter = "active"; // active | history
let selectedIncidentId = null;
let knownIncidentIds = null;
let blinkTimer = null;
let unsubConnection = null;
let unsubData = [];
let pendingConfirmIncident = null;

function serverNow() {
  return Date.now() + serverOffsetMs;
}

function showErrorState(title, message) {
  stateLoading.hidden = true;
  petugasContent.hidden = true;
  errorTitle.textContent = title;
  errorDesc.textContent = message;
  stateError.hidden = false;
}

function setMobilePane(pane) {
  const isQueue = pane === "queue";
  mobileTabQueue.setAttribute("aria-selected", String(isQueue));
  mobileTabDetail.setAttribute("aria-selected", String(!isQueue));
  paneQueue.classList.toggle("petugas-pane-hidden", !isQueue);
  paneDetail.classList.toggle("petugas-pane-hidden", isQueue);
  if (!isQueue) {
    mapController.invalidate();
  }
}

function stopTitleBlink() {
  if (blinkTimer) {
    window.clearInterval(blinkTimer);
    blinkTimer = null;
  }
  document.title = baseDocTitle;
}

function startTitleBlink(incidentId) {
  stopTitleBlink();
  let flip = false;
  let ticks = 0;
  blinkTimer = window.setInterval(() => {
    flip = !flip;
    document.title = flip ? `[BARU] ${incidentId} — Panel Petugas` : baseDocTitle;
    ticks += 1;
    if (ticks >= 24) {
      stopTitleBlink();
    }
  }, 600);
}

function maybeNotifyNewIncident(inc) {
  if (headerCtrl) {
    headerCtrl.sound.playAlert();
  }
  startTitleBlink(inc.id);

  if (
    window.isSecureContext &&
    "Notification" in window &&
    window.Notification.permission === "granted"
  ) {
    try {
      new window.Notification("Kejadian Jatuh BARU", {
        body: `${inc.id} · Puncak ${Number(inc.peakTiltDeg || 0).toFixed(1)}°`,
      });
    } catch (e) {}
  }
}

function refreshStopwatchAndClock() {
  const now = serverNow();
  hdrClock.textContent = formatWibTime(now);

  const selected = allIncidents.find((i) => i.id === selectedIncidentId);
  if (selected) {
    const createdAt = Number(selected.createdAt || 0);
    const endedAt =
      selected.handling?.status === "SELESAI"
        ? Number(selected.handling?.updatedAt || now)
        : now;
    detailStopwatch.textContent = createdAt > 0 ? formatDuration(endedAt - createdAt) : "00:00";
    detailLocAge.textContent = formatRelativeAge(createdAt, now);
  }
}

function getFilteredQueue() {
  if (queueFilter === "history") {
    return allIncidents.filter((inc) => inc.handling?.status === "SELESAI");
  }
  return allIncidents.filter((inc) => inc.handling?.status !== "SELESAI");
}

function renderQueue() {
  const activeItems = allIncidents.filter((inc) => inc.handling?.status !== "SELESAI");
  const historyItems = allIncidents.filter((inc) => inc.handling?.status === "SELESAI");
  const baruCount = activeItems.filter((inc) => (inc.handling?.status || "BARU") === "BARU").length;

  tabQueueActive.textContent = `Aktif (${activeItems.length})`;
  tabQueueHistory.textContent = `Riwayat (${historyItems.length})`;

  hdrLiveDot.dataset.state = baruCount > 0 ? "alert" : "online";
  hdrActiveSummary.textContent = `${activeItems.length} Kejadian Aktif (${baruCount} BARU)`;

  const list = getFilteredQueue();
  queueList.innerHTML = "";

  if (list.length === 0) {
    selectedIncidentId = null;
    queueEmpty.hidden = false;
    return;
  }
  queueEmpty.hidden = true;

  const now = serverNow();
  if (!selectedIncidentId || !list.some((i) => i.id === selectedIncidentId)) {
    selectedIncidentId = list[0].id;
  }

  for (const inc of list) {
    const status = inc.handling?.status || "BARU";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "queue-item";
    btn.setAttribute("role", "option");
    btn.dataset.handling = status;
    btn.setAttribute("aria-selected", String(inc.id === selectedIncidentId));

    const top = document.createElement("div");
    top.className = "queue-item-top";
    const statusText = document.createElement("span");
    statusText.textContent = status === "BARU" ? "BARU · BELUM DITANGANI" : HANDLING_LABELS[status] || status;
    const ageText = document.createElement("span");
    ageText.className = "mono";
    ageText.textContent = formatRelativeAge(inc.createdAt, now);
    top.appendChild(statusText);
    top.appendChild(ageText);

    const idEl = document.createElement("div");
    idEl.className = "queue-item-id mono";
    idEl.textContent = inc.id;

    const meta1 = document.createElement("div");
    meta1.className = "queue-item-meta mono";
    meta1.textContent = `${formatWibTime(inc.createdAt)} · MMA845x: ${Number(inc.peakTiltDeg || 0).toFixed(1)}° · ${Number(inc.speedKmhAtFall || 0).toFixed(1)} km/jam`;

    const meta2 = document.createElement("div");
    meta2.className = "queue-item-meta";
    meta2.textContent = `Panggilan: ${mapCallStatus(inc.call).label}`;

    btn.appendChild(top);
    btn.appendChild(idEl);
    btn.appendChild(meta1);
    btn.appendChild(meta2);

    btn.addEventListener("click", () => {
      selectedIncidentId = inc.id;
      renderQueue();
      renderDetail();
      if (window.innerWidth <= 768) {
        setMobilePane("detail");
      }
    });

    queueList.appendChild(btn);
  }
}

function renderDetail() {
  const inc = allIncidents.find((i) => i.id === selectedIncidentId) || null;
  if (!inc) {
    detailEmpty.hidden = false;
    detailBody.hidden = true;
    return;
  }

  detailEmpty.hidden = true;
  detailBody.hidden = false;

  const status = inc.handling?.status || "BARU";
  detailAlertCard.dataset.handling = status;
  detailKicker.textContent =
    status === "BARU"
      ? "Kejadian Terpilih · Belum Ditangani"
      : `Kejadian Terpilih · ${HANDLING_LABELS[status] || status}`;
  detailIncidentId.textContent = inc.id;
  detailSummaryLine.textContent =
    `${formatWibDateTime(inc.createdAt)} · Puncak: ${Number(inc.peakTiltDeg || 0).toFixed(1)}° · ` +
    `Kec. Sblm: ${Number(inc.speedKmhAtFall || 0).toFixed(1)} km/jam (${inc.rpmAtFall ?? 0} RPM) · ` +
    `Mesin diputus (kontrol lokal ESP32)`;

  // Lokasi Terdaftar
  const lat = currentDevice?.locationLat ?? null;
  const lng = currentDevice?.locationLng ?? null;
  const lbl = inc.locationLabel || currentDevice?.locationLabel || "Lokasi belum tersedia";
  detailLocLabel.textContent = lbl;
  const hasCoords = mapController.update(lat, lng, "JATUH");
  if (hasCoords) {
    detailLocCoords.textContent = `${Number(lat).toFixed(6)}, ${Number(lng).toFixed(6)}`;
    btnDetailCopy.disabled = false;
    btnDetailMaps.href = `https://maps.google.com/?q=${Number(lat)},${Number(lng)}`;
    btnDetailMaps.removeAttribute("aria-disabled");
  } else {
    detailLocCoords.textContent = "Lokasi belum tersedia";
    btnDetailCopy.disabled = true;
    btnDetailMaps.href = "https://maps.google.com/";
    btnDetailMaps.setAttribute("aria-disabled", "true");
  }
  mapController.invalidate();

  // Profil Minimal Pengendara (S7: hanya tampil selama belum SELESAI)
  if (status === "SELESAI") {
    cardRiderProfile.hidden = true;
  } else {
    cardRiderProfile.hidden = false;
    riderName.textContent = currentDevice?.rider?.name || DEFAULT_RIDER.name;
    riderPlate.textContent = currentDevice?.rider?.plate || DEFAULT_RIDER.plate;
    riderDevice.textContent = inc.deviceId || DEVICE_ID;
  }

  // Panggilan Suara
  const callObj = inc.call || { status: "pending" };
  const mappedCall = mapCallStatus(callObj);
  detailCallSid.textContent = `SID: ${callObj.sid || "-"}`;
  detailCallTitle.dataset.tone = mappedCall.tone;
  detailCallTitle.textContent = callObj.updatedAt
    ? `${mappedCall.label} · ${formatWibTime(callObj.updatedAt)}`
    : mappedCall.label;
  const masked = callObj.toMasked || "kontak uji terdaftar";
  detailCallDesc.textContent = callObj.dryRun
    ? `Mode uji dry-run ke ${masked}.`
    : `Panggilan suara dikirim ke ${masked}.`;

  [detailCallStep1, detailCallStep2, detailCallStep3].forEach((el, index) => {
    const stepNumber = index + 1;
    el.dataset.active = String(!mappedCall.failed && mappedCall.steps >= stepNumber);
    el.dataset.failed = String(mappedCall.failed && mappedCall.steps === stepNumber);
  });

  const canEditCall = callObj.dryRun !== false && (currentRole === "petugas" || currentRole === "tim");
  callActionButtons.querySelectorAll("button").forEach((btn) => {
    const btnStatus = btn.dataset.callStatus;
    btn.disabled = !canEditCall;
    btn.classList.toggle("btn-active", callObj.status === btnStatus);
  });

  // Stepper 5 langkah
  const activeIdx = HANDLING_STEPS.indexOf(status);
  petugasStepper.querySelectorAll(".step-box").forEach((box, idx) => {
    if (idx < activeIdx) {
      box.dataset.stepState = "done";
    } else if (idx === activeIdx) {
      box.dataset.stepState = status === "BARU" ? "current-alert" : "current";
    } else {
      box.dataset.stepState = "pending";
    }
  });

  // Tombol satu arah (M15)
  const nextInfo = NEXT_HANDLING_ACTION[status] || null;
  handlingActionButtons.querySelectorAll("button").forEach((btn) => {
    const target = btn.dataset.targetStatus;
    const isNext = nextInfo && nextInfo.next === target;
    btn.disabled = !isNext || currentRole !== "petugas";
    btn.classList.toggle("btn-accent", Boolean(isNext));
  });

  // Log perubahan (S3)
  handlingLogList.innerHTML = "";
  const rawLog = inc.handling?.log ? Object.values(inc.handling.log) : [];
  rawLog.sort((a, b) => Number(a.at || 0) - Number(b.at || 0));
  if (rawLog.length === 0) {
    const li = document.createElement("li");
    li.textContent = `Belum ada pembaruan petugas (dibuat ${formatWibDateTime(inc.createdAt)}).`;
    handlingLogList.appendChild(li);
  } else {
    for (const entry of rawLog) {
      const li = document.createElement("li");
      li.className = "mono";
      li.textContent = `${formatWibDateTime(entry.at)} · ${HANDLING_LABELS[entry.status] || entry.status} · Oleh: ${entry.by}`;
      handlingLogList.appendChild(li);
    }
  }

  refreshStopwatchAndClock();
}

const healedCallIds = new Set();

function autoHealCompletedCalls(incidents) {
  if (!servicesRef || (currentRole !== "petugas" && currentRole !== "tim")) return;
  for (const inc of incidents) {
    if (healedCallIds.has(inc.id)) continue;
    const hStatus = inc.handling?.status;
    const cStatus = inc.call?.status || "pending";
    if (
      hStatus === "SELESAI" &&
      inc.call?.dryRun !== false &&
      (cStatus === "ringing" || cStatus === "queued" || cStatus === "in-progress")
    ) {
      healedCallIds.add(inc.id);
      updateDryRunCallStatus(inc, "completed");
    }
  }
}

async function advanceHandlingStatus(inc, nextStatus) {
  if (!servicesRef || !inc) return;
  const { db, dbMod } = servicesRef;
  const incidentsPath = "incidents";
  const now = Math.floor(serverNow());
  const existingLog = inc.handling?.log && typeof inc.handling.log === "object" ? { ...inc.handling.log } : {};
  const logKey = `step-${now}-${nextStatus.toLowerCase()}`;
  existingLog[logKey] = {
    status: nextStatus,
    by: actorName,
    at: now,
  };

  handlingWriteFeedback.textContent = "Menyimpan perubahan status...";
  try {
    const writes = [
      dbMod.set(dbMod.ref(db, `${incidentsPath}/${inc.id}/handling`), {
        status: nextStatus,
        updatedAt: now,
        updatedBy: actorName,
        log: existingLog,
      }),
    ];
    const syncedCall = buildSyncedDryRunCall(inc, {
      handlingStatus: nextStatus,
      nowMs: now,
    });
    if (syncedCall) {
      writes.push(dbMod.set(dbMod.ref(db, `${incidentsPath}/${inc.id}/call`), syncedCall));
    }
    await Promise.all(writes);
    if (nextStatus === "SELESAI") {
      stopTitleBlink();
    }
    handlingWriteFeedback.textContent = `Status diperbarui ke ${HANDLING_LABELS[nextStatus]} (${formatWibTime(now)})`;
  } catch (err) {
    const msg = String(err?.code || err?.message || "");
    if (msg.toLowerCase().includes("permission")) {
      handlingWriteFeedback.textContent = "Ditolak aturan Firebase: pastikan Rules terbaru sudah di-Publish di Firebase Console.";
    } else {
      handlingWriteFeedback.textContent = `Gagal menyimpan status: ${msg}`;
    }
  }
}

async function updateDryRunCallStatus(inc, nextCallStatus) {
  if (!servicesRef || !inc) return;
  const { db, dbMod } = servicesRef;
  const now = Math.floor(serverNow());
  const nextCall = buildSyncedDryRunCall(inc, {
    explicitCallStatus: nextCallStatus,
    nowMs: now,
  });
  if (!nextCall) return;

  try {
    await dbMod.set(dbMod.ref(db, `incidents/${inc.id}/call`), nextCall);
    handlingWriteFeedback.textContent = `Status panggilan diperbarui ke ${mapCallStatus(nextCall).label} (${formatWibTime(now)})`;
  } catch (err) {
    handlingWriteFeedback.textContent = `Gagal memperbarui panggilan: ${err?.code || err?.message}`;
  }
}

callActionButtons.addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-call-status]");
  if (!btn || btn.disabled) return;
  const inc = allIncidents.find((i) => i.id === selectedIncidentId);
  if (!inc) return;
  updateDryRunCallStatus(inc, btn.dataset.callStatus);
});

handlingActionButtons.addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-target-status]");
  if (!btn || btn.disabled) return;
  const inc = allIncidents.find((i) => i.id === selectedIncidentId);
  if (!inc) return;
  const target = btn.dataset.targetStatus;

  if (target === "SELESAI") {
    pendingConfirmIncident = inc;
    dialogSelesaiDesc.textContent = `Kejadian ${inc.id} akan ditandai SELESAI dan dipindahkan ke tab Riwayat. Nama petugas (${actorName}) dan waktu WIB dicatat.`;
    confirmSelesaiDialog.showModal();
    return;
  }

  advanceHandlingStatus(inc, target);
});

confirmSelesaiDialog.addEventListener("close", () => {
  const chosen = confirmSelesaiDialog.returnValue;
  confirmSelesaiDialog.returnValue = "";
  if (chosen === "confirm" && pendingConfirmIncident) {
    const targetInc = pendingConfirmIncident;
    pendingConfirmIncident = null;
    advanceHandlingStatus(targetInc, "SELESAI");
  } else {
    pendingConfirmIncident = null;
  }
});

function clearDataListeners() {
  unsubData.forEach((fn) => {
    try {
      fn();
    } catch (e) {}
  });
  unsubData = [];
}

function subscribeToDeviceIncidents() {
  clearDataListeners();
  knownIncidentIds = null;
  selectedIncidentId = null;

  const { db, dbMod } = servicesRef;
  const devicePath = `devices/${DEVICE_ID}`;
  const incidentsPath = "incidents";

  const unsubDev = dbMod.onValue(
    dbMod.ref(db, devicePath),
    (snap) => {
      currentDevice = snap.exists() ? snap.val() : null;
      renderDetail();
    }
  );

  const unsubInc = dbMod.onValue(
    dbMod.ref(db, incidentsPath),
    (snap) => {
      stateLoading.hidden = true;
      stateError.hidden = true;
      petugasContent.hidden = false;

      allIncidents = snap.exists() ? normalizeIncidentsList(snap.val()) : [];
      const currentIds = new Set(allIncidents.map((i) => i.id));
      if (knownIncidentIds !== null) {
        const newlyArrivedBaru = allIncidents.filter(
          (i) => !knownIncidentIds.has(i.id) && (i.handling?.status || "BARU") === "BARU"
        );
        if (newlyArrivedBaru.length > 0) {
          selectedIncidentId = newlyArrivedBaru[0].id;
          maybeNotifyNewIncident(newlyArrivedBaru[0]);
        }
      }
      knownIncidentIds = currentIds;

      autoHealCompletedCalls(allIncidents);
      renderQueue();
      renderDetail();
    },
    (err) => {
      showErrorState("Gagal memuat antrean kejadian", `Terjadi kendala membaca ${incidentsPath} (${err.code || err.message}).`);
    }
  );

  unsubData.push(unsubDev, unsubInc);
}

tabQueueActive.addEventListener("click", () => {
  queueFilter = "active";
  tabQueueActive.setAttribute("aria-selected", "true");
  tabQueueHistory.setAttribute("aria-selected", "false");
  selectedIncidentId = null;
  renderQueue();
  renderDetail();
});

tabQueueHistory.addEventListener("click", () => {
  queueFilter = "history";
  tabQueueActive.setAttribute("aria-selected", "false");
  tabQueueHistory.setAttribute("aria-selected", "true");
  selectedIncidentId = null;
  renderQueue();
  renderDetail();
});

mobileTabQueue.addEventListener("click", () => setMobilePane("queue"));
mobileTabDetail.addEventListener("click", () => setMobilePane("detail"));

btnDetailCopy.addEventListener("click", async () => {
  const txt = detailLocCoords.textContent;
  if (!txt || txt === "Lokasi belum tersedia") return;
  try {
    await navigator.clipboard.writeText(txt);
    const prev = btnDetailCopy.textContent;
    btnDetailCopy.textContent = "Koordinat Disalin";
    window.setTimeout(() => {
      btnDetailCopy.textContent = prev;
    }, 1600);
  } catch (e) {}
});

btnRetry.addEventListener("click", () => {
  if (servicesRef) {
    stateError.hidden = true;
    stateLoading.hidden = false;
    subscribeToDeviceIncidents();
  } else {
    window.location.reload();
  }
});

if (window.isSecureContext && "Notification" in window && window.Notification.permission === "default") {
  btnNotifyPerm.hidden = false;
  btnNotifyPerm.addEventListener("click", async () => {
    try {
      const res = await window.Notification.requestPermission();
      if (res !== "default") {
        btnNotifyPerm.hidden = true;
      }
    } catch (e) {}
  });
}

window.setInterval(refreshStopwatchAndClock, 1000);
window.addEventListener("beforeunload", () => {
  stopTitleBlink();
  clearDataListeners();
  if (unsubConnection) unsubConnection();
});

requireRole(
  ["petugas", "tim"],
  ({ user, profile, role, services }) => {
    servicesRef = services;
    currentRole = role;
    actorName = profile?.name || user?.email || "Petugas";

    headerCtrl = initAppHeader({
      role,
      userName: actorName,
    });

    bannerTimReadonly.hidden = role !== "tim";

    unsubConnection = watchFirebaseConnection(services, {
      onOffset: (offset) => {
        serverOffsetMs = offset;
      },
      onConnected: (connected) => {
        bannerOffline.hidden = connected;
      },
    });

    subscribeToDeviceIncidents();
  },
  (blockedMsg) => {
    showErrorState("Akses Ditolak", blockedMsg || "Anda tidak punya akses ke halaman ini.");
  }
);
