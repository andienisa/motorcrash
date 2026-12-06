import { getFirebaseServices, isFirebaseConfigured } from "./firebase-init.js";
import {
  fetchUserProfile,
  getRouteForRole,
  initThemeToggle,
  signOutUser,
} from "./auth-guard.js";

const tabLogin = document.getElementById("tab-login");
const tabRegister = document.getElementById("tab-register");
const panelLogin = document.getElementById("panel-login");
const panelRegister = document.getElementById("panel-register");
const formLogin = document.getElementById("form-login");
const formRegister = document.getElementById("form-register");
const authAlert = document.getElementById("auth-alert");
const authCard = document.getElementById("auth-card");
const timChooser = document.getElementById("tim-chooser");
const chooserUserInfo = document.getElementById("chooser-user-info");
const btnLogoutTim = document.getElementById("btn-logout-tim");
const btnLoginSubmit = document.getElementById("btn-login-submit");
const btnRegisterSubmit = document.getElementById("btn-register-submit");
const themeToggleBtn = document.getElementById("btn-theme-toggle");

initThemeToggle(themeToggleBtn);

function showAlert(message, type = "error") {
  authAlert.textContent = message;
  authAlert.setAttribute("data-type", type);
  authAlert.hidden = false;
}

function clearAlert() {
  authAlert.textContent = "";
  authAlert.removeAttribute("data-type");
  authAlert.hidden = true;
}

function setActiveTab(mode) {
  const isLogin = mode === "login";
  tabLogin.setAttribute("aria-selected", String(isLogin));
  tabRegister.setAttribute("aria-selected", String(!isLogin));
  panelLogin.hidden = !isLogin;
  panelRegister.hidden = isLogin;
  clearAlert();
}

function showTimChooser(user, profile) {
  const displayName = profile?.name || user.email || "Anggota Tim";
  chooserUserInfo.textContent = `Masuk sebagai ${displayName} (peran: tim)`;
  authCard.hidden = true;
  timChooser.hidden = false;
}

function showAuthCard() {
  timChooser.hidden = true;
  authCard.hidden = false;
}

function translateAuthError(err) {
  const code = err?.code || "";
  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found"
  ) {
    return "Email atau kata sandi salah.";
  }
  if (code === "auth/invalid-email") {
    return "Format alamat email tidak valid.";
  }
  if (code === "auth/email-already-in-use") {
    return "Email ini sudah terdaftar. Silakan masuk menggunakan tab Masuk.";
  }
  if (code === "auth/weak-password") {
    return "Kata sandi terlalu lemah. Gunakan minimal 6 karakter.";
  }
  if (code === "auth/network-request-failed") {
    return "Koneksi jaringan terputus. Periksa internet Anda lalu coba lagi.";
  }
  if (code === "auth/too-many-requests") {
    return "Terlalu banyak percobaan masuk. Tunggu beberapa saat lalu coba lagi.";
  }
  return "Terjadi gangguan saat memproses permintaan. Silakan coba lagi.";
}

async function handleSignedInUser(user) {
  const profile = await fetchUserProfile(user.uid);
  const role = profile?.role;

  if (!role) {
    await signOutUser();
    showAuthCard();
    showAlert("Peran akun belum terdaftar di database. Hubungi tim pengembang.", "error");
    return;
  }

  if (role === "perangkat") {
    await signOutUser();
    showAuthCard();
    showAlert("Akun perangkat (ESP32) tidak memiliki akses ke dashboard web.", "error");
    return;
  }

  if (role === "tim") {
    showTimChooser(user, profile);
    return;
  }

  const targetRoute = getRouteForRole(role);
  if (targetRoute) {
    window.location.replace(targetRoute);
    return;
  }

  await signOutUser();
  showAuthCard();
  showAlert("Peran akun tidak dikenali.", "error");
}

tabLogin.addEventListener("click", () => setActiveTab("login"));
tabRegister.addEventListener("click", () => setActiveTab("register"));

btnLogoutTim.addEventListener("click", async () => {
  await signOutUser();
  showAuthCard();
  setActiveTab("login");
  showAlert("Anda telah keluar dari sesi.", "info");
});

formLogin.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearAlert();

  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;

  if (!email || !password) {
    showAlert("Isi email dan kata sandi terlebih dahulu.", "error");
    return;
  }

  if (!isFirebaseConfigured()) {
    showAlert(
      "Database Firebase belum disambungkan (.env belum diisi). Tampilan sudah siap dan akan aktif setelah .env dilengkapi.",
      "info"
    );
    return;
  }

  btnLoginSubmit.disabled = true;
  btnLoginSubmit.textContent = "Memeriksa akun...";

  try {
    const services = await getFirebaseServices();
    const cred = await services.authMod.signInWithEmailAndPassword(
      services.auth,
      email,
      password
    );
    await handleSignedInUser(cred.user);
  } catch (err) {
    showAlert(translateAuthError(err), "error");
  } finally {
    btnLoginSubmit.disabled = false;
    btnLoginSubmit.textContent = "Masuk";
  }
});

formRegister.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearAlert();

  const name = document.getElementById("reg-name").value.trim();
  const email = document.getElementById("reg-email").value.trim();
  const password = document.getElementById("reg-password").value;
  const passwordConfirm = document.getElementById("reg-password-confirm").value;

  if (!name || !email || !password || !passwordConfirm) {
    showAlert("Lengkapi semua kolom pendaftaran terlebih dahulu.", "error");
    return;
  }

  if (password.length < 6) {
    showAlert("Kata sandi minimal 6 karakter.", "error");
    return;
  }

  if (password !== passwordConfirm) {
    showAlert("Konfirmasi kata sandi tidak cocok.", "error");
    return;
  }

  if (!isFirebaseConfigured()) {
    showAlert(
      "Database Firebase belum disambungkan (.env belum diisi). Pendaftaran akan membuat akun Pengendara setelah .env dilengkapi.",
      "info"
    );
    return;
  }

  btnRegisterSubmit.disabled = true;
  btnRegisterSubmit.textContent = "Mendaftarkan akun...";

  try {
    const services = await getFirebaseServices();
    const cred = await services.authMod.createUserWithEmailAndPassword(
      services.auth,
      email,
      password
    );
    await services.dbMod.set(
      services.dbMod.ref(services.db, `users/${cred.user.uid}`),
      {
        role: "pengendara",
        name,
      }
    );
    window.location.replace("/pengendara");
  } catch (err) {
    showAlert(translateAuthError(err), "error");
  } finally {
    btnRegisterSubmit.disabled = false;
    btnRegisterSubmit.textContent = "Daftar sebagai Pengendara";
  }
});

// Pantau sesi masuk bila Firebase sudah dikonfigurasi
if (isFirebaseConfigured()) {
  getFirebaseServices()
    .then((services) => {
      if (!services) return;
      services.authMod.onAuthStateChanged(services.auth, async (user) => {
        if (user) {
          try {
            await handleSignedInUser(user);
          } catch (err) {
            showAlert("Gagal memuat peran pengguna. Periksa koneksi jaringan.", "error");
          }
        }
      });
    })
    .catch(() => {
      showAlert("Gagal memuat layanan Firebase. Periksa koneksi internet.", "error");
    });
}
