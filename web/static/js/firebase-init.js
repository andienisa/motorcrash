const FIREBASE_SDK_VERSION = "10.14.1";

let cachedServices = null;

/**
 * Memeriksa apakah konfigurasi Firebase Web SDK sudah diisi di .env.
 */
export function isFirebaseConfigured() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || typeof cfg !== "object") {
    return false;
  }
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.databaseURL && cfg.projectId);
}

/**
 * Memuat Firebase App, Auth, dan Realtime Database versi dipin secara malas.
 * Mengembalikan null bila .env Firebase belum disambungkan.
 */
export async function getFirebaseServices() {
  if (!isFirebaseConfigured()) {
    return null;
  }
  if (cachedServices) {
    return cachedServices;
  }

  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}`;
  const [appMod, authMod, dbMod] = await Promise.all([
    import(`${base}/firebase-app.js`),
    import(`${base}/firebase-auth.js`),
    import(`${base}/firebase-database.js`),
  ]);

  const app = appMod.getApps().length
    ? appMod.getApp()
    : appMod.initializeApp(window.FIREBASE_CONFIG);

  const auth = authMod.getAuth(app);
  const db = dbMod.getDatabase(app);

  cachedServices = {
    app,
    auth,
    db,
    authMod,
    dbMod,
  };
  return cachedServices;
}
