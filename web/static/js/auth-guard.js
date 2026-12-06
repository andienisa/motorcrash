import { getFirebaseServices } from "./firebase-init.js";

const THEME_STORAGE_KEY = "mtr_theme";

/**
 * Menginisialisasi tombol pengubah mode Gelap/Terang dan menyimpannya di peramban.
 */
export function initThemeToggle(buttonEl) {
  if (!buttonEl) return;

  const syncLabel = () => {
    const isLight = document.documentElement.getAttribute("data-theme") === "light";
    buttonEl.textContent = isLight ? "Mode Gelap" : "Mode Terang";
    buttonEl.setAttribute("aria-pressed", String(isLight));
  };

  syncLabel();

  buttonEl.addEventListener("click", () => {
    const isCurrentlyLight = document.documentElement.getAttribute("data-theme") === "light";
    if (isCurrentlyLight) {
      document.documentElement.removeAttribute("data-theme");
      try {
        localStorage.setItem(THEME_STORAGE_KEY, "dark");
      } catch (e) {}
    } else {
      document.documentElement.setAttribute("data-theme", "light");
      try {
        localStorage.setItem(THEME_STORAGE_KEY, "light");
      } catch (e) {}
    }
    syncLabel();
  });
}

/**
 * Mengembalikan URL tujuan sesuai peran pengguna (Opsi A).
 */
export function getRouteForRole(role) {
  if (role === "pengendara") return "/pengendara";
  if (role === "petugas") return "/petugas";
  return null;
}

/**
 * Membaca profil dan peran pengguna dari /users/{uid}.
 */
export async function fetchUserProfile(uid) {
  const services = await getFirebaseServices();
  if (!services) return null;

  const { db, dbMod } = services;
  const snapshot = await dbMod.get(dbMod.ref(db, `users/${uid}`));
  if (!snapshot.exists()) {
    return null;
  }
  return snapshot.val();
}

/**
 * Keluar dari sesi Firebase Authentication.
 */
export async function signOutUser() {
  const services = await getFirebaseServices();
  if (!services) return;
  await services.authMod.signOut(services.auth);
}

/**
 * Penjaga halaman (M2) untuk halaman /pengendara, /petugas, dan /uji.
 * Jika peran tidak cocok, menampilkan pesan penolakan akses dan tombol kembali.
 */
export async function requireRole(allowedRoles, onAuthorized, onBlocked) {
  const services = await getFirebaseServices();
  if (!services) {
    if (onBlocked) {
      onBlocked("Konfigurasi Firebase belum disambungkan (.env belum diisi).");
    }
    return () => {};
  }

  const { auth, authMod } = services;
  return authMod.onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.replace("/");
      return;
    }

    try {
      const profile = await fetchUserProfile(user.uid);
      const role = profile?.role;

      if (!role || !allowedRoles.includes(role)) {
        if (onBlocked) {
          onBlocked("Anda tidak punya akses ke halaman ini.");
        }
        return;
      }

      if (onAuthorized) {
        onAuthorized({ user, profile, role, services });
      }
    } catch (err) {
      if (onBlocked) {
        onBlocked("Gagal memeriksa hak akses akun. Periksa koneksi jaringan.");
      }
    }
  });
}
