import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { get, ref } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";
import { auth, db, configError } from "./firebase-client.js";

const ROLE_HOME = {
  pengendara: "/pengendara",
  petugas: "/petugas",
  tim: "/uji",
};

const AUTH_ERROR_MESSAGES = {
  "auth/invalid-credential": "Email atau kata sandi salah.",
  "auth/wrong-password": "Email atau kata sandi salah.",
  "auth/user-not-found": "Akun dengan email tersebut tidak ditemukan.",
  "auth/invalid-email": "Format email tidak valid.",
  "auth/missing-password": "Kata sandi wajib diisi.",
  "auth/user-disabled": "Akun ini dinonaktifkan. Hubungi tim.",
  "auth/too-many-requests": "Terlalu banyak percobaan masuk. Tunggu beberapa saat lalu coba lagi.",
  "auth/network-request-failed": "Koneksi jaringan terputus. Periksa internet Anda lalu coba lagi.",
};

function mapAuthError(err) {
  const code = err && typeof err.code === "string" ? err.code : "";
  return AUTH_ERROR_MESSAGES[code] || "Gagal masuk. Periksa email, kata sandi, dan koneksi Anda.";
}

async function fetchUserProfile(uid) {
  const snapshot = await get(ref(db, `users/${uid}`));
  if (!snapshot.exists()) {
    return null;
  }
  const value = snapshot.val();
  if (!value || typeof value !== "object") {
    return null;
  }
  return {
    role: typeof value.role === "string" ? value.role : "",
    name: typeof value.name === "string" ? value.name : "",
  };
}

function bindCommonActions() {
  document.querySelectorAll('[data-action="retry"]').forEach((btn) => {
    btn.addEventListener("click", () => {
      window.location.reload();
    });
  });

  document.querySelectorAll('[data-action="logout"]').forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (auth) {
        try {
          await signOut(auth);
        } catch {
          // Tetap arahkan ke halaman masuk jika signOut gagal karena jaringan.
        }
      }
      window.location.replace("/");
    });
  });
}

function setVisible(el, show) {
  if (!el) return;
  el.classList.toggle("hidden", !show);
}

/**
 * Menginisialisasi halaman masuk "/" (M1, M4) serta pengalihan berdasarkan peran.
 */
export function initLoginPage() {
  bindCommonActions();

  const loadingBox = document.getElementById("login-loading");
  const loadingText = document.getElementById("login-loading-text");
  const errorBox = document.getElementById("login-error");
  const errorTitle = document.getElementById("login-error-title");
  const errorMessage = document.getElementById("login-error-message");
  const errorActions = document.getElementById("login-error-actions");
  const forceLogoutBtn = document.getElementById("login-force-logout");
  const form = document.getElementById("login-form");
  const emailInput = document.getElementById("email");
  const passwordInput = document.getElementById("password");
  const submitBtn = document.getElementById("login-submit");

  function showError(title, message, { showRetry = false, showLogout = false } = {}) {
    errorTitle.textContent = title;
    errorMessage.textContent = message;
    setVisible(errorBox, true);
    setVisible(errorActions, showRetry || showLogout);
    setVisible(forceLogoutBtn, showLogout);
  }

  if (configError) {
    setVisible(loadingBox, false);
    setVisible(form, false);
    showError("Konfigurasi belum siap", configError, { showRetry: true });
    return;
  }

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      setVisible(loadingBox, false);
      setVisible(form, true);
      return;
    }

    setVisible(form, false);
    setVisible(errorBox, false);
    loadingText.textContent = "Memeriksa peran akun...";
    setVisible(loadingBox, true);

    try {
      const profile = await fetchUserProfile(user.uid);
      const role = profile ? profile.role : "";

      if (role === "perangkat") {
        setVisible(loadingBox, false);
        showError(
          "Akses web ditolak",
          "Akun perangkat (ESP32) tidak digunakan untuk membuka dashboard web.",
          { showLogout: true }
        );
        return;
      }

      if (!role || !ROLE_HOME[role]) {
        setVisible(loadingBox, false);
        showError(
          "Peran akun tidak dikenali",
          "Peran pengguna pada /users belum diatur atau tidak valid. Hubungi tim.",
          { showLogout: true }
        );
        return;
      }

      window.location.replace(ROLE_HOME[role]);
    } catch {
      setVisible(loadingBox, false);
      showError(
        "Gagal membaca data peran",
        "Tidak dapat terhubung ke Firebase Realtime Database. Periksa jaringan lalu coba lagi.",
        { showRetry: true, showLogout: true }
      );
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setVisible(errorBox, false);

    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || !password) {
      showError("Data belum lengkap", "Email dan kata sandi wajib diisi.");
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Memeriksa...";

    try {
      await signInWithEmailAndPassword(auth, email, password);
      // Pengalihan ditangani oleh listener onAuthStateChanged di atas.
    } catch (err) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Masuk";
      showError("Gagal masuk", mapAuthError(err));
    }
  });
}

/**
 * Menjaga halaman terproteksi (/pengendara, /petugas, /uji) sesuai daftar peran (M2, M4).
 */
export function guardPage(allowedRoles, onAuthorized = null) {
  bindCommonActions();

  const loadingEl = document.getElementById("guard-loading");
  const errorEl = document.getElementById("guard-error");
  const errorTitle = document.getElementById("guard-error-title");
  const errorMessage = document.getElementById("guard-error-message");
  const deniedEl = document.getElementById("guard-denied");
  const deniedMessage = document.getElementById("guard-denied-message");
  const backLink = document.getElementById("guard-back-link");
  const contentEl = document.getElementById("guard-content");
  const userNameEl = document.getElementById("guard-user-name");
  const userRoleEl = document.getElementById("guard-user-role");

  if (configError) {
    setVisible(loadingEl, false);
    errorTitle.textContent = "Konfigurasi belum siap";
    errorMessage.textContent = configError;
    setVisible(errorEl, true);
    return;
  }

  let initialized = false;

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.replace("/");
      return;
    }

    try {
      const profile = await fetchUserProfile(user.uid);
      const role = profile ? profile.role : "";

      if (!role || role === "perangkat" || !allowedRoles.includes(role)) {
        setVisible(loadingEl, false);
        const homeUrl = ROLE_HOME[role] || "/";
        if (backLink) {
          backLink.setAttribute("href", homeUrl);
        }
        if (deniedMessage && role === "perangkat") {
          deniedMessage.textContent = "Akun perangkat (ESP32) tidak diperbolehkan membuka dashboard web.";
        }
        setVisible(deniedEl, true);
        return;
      }

      if (userNameEl) {
        userNameEl.textContent = profile.name || user.email || "-";
      }
      if (userRoleEl) {
        userRoleEl.textContent = role;
      }

      setVisible(loadingEl, false);
      setVisible(contentEl, true);

      if (!initialized && typeof onAuthorized === "function") {
        initialized = true;
        onAuthorized({ user, profile });
      }
    } catch {
      setVisible(loadingEl, false);
      errorTitle.textContent = "Gagal memeriksa izin akun";
      errorMessage.textContent = "Koneksi ke Firebase terputus atau izin baca ditolak.";
      setVisible(errorEl, true);
    }
  });
}
