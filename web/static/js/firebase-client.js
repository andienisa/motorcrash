import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-database.js";

const REQUIRED_KEYS = ["apiKey", "authDomain", "databaseURL", "projectId", "appId"];

function readInjectedConfig() {
  const configEl = document.getElementById("firebase-config");
  if (!configEl) {
    return { config: null, error: "Konfigurasi Firebase tidak ditemukan di halaman." };
  }

  try {
    const parsed = JSON.parse(configEl.textContent || "{}");
    const missing = REQUIRED_KEYS.filter((key) => !parsed[key]);
    if (missing.length > 0) {
      return {
        config: null,
        error: `Konfigurasi Firebase di .env belum lengkap (${missing.join(", ")}).`,
      };
    }
    return { config: parsed, error: null };
  } catch {
    return { config: null, error: "Konfigurasi Firebase tidak valid." };
  }
}

const { config, error: readError } = readInjectedConfig();

let app = null;
let auth = null;
let db = null;
let configError = readError;

if (config) {
  try {
    app = initializeApp(config);
    auth = getAuth(app);
    db = getDatabase(app);
  } catch {
    configError = "Gagal menginisialisasi Firebase Web SDK. Periksa nilai di .env.";
  }
}

export { app, auth, db, configError };
