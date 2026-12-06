"""Pintu masuk server Flask untuk Dashboard Sistem Deteksi Jatuh Sepeda Motor."""

import os

from dotenv import load_dotenv
from flask import Flask, render_template

load_dotenv()

app = Flask(
    __name__,
    template_folder="web/templates",
    static_folder="web/static",
)


def _load_firebase_web_config():
    """Mengambil hanya konfigurasi publik Firebase Web SDK dari variabel .env."""
    return {
        "apiKey": os.getenv("FIREBASE_API_KEY", "").strip(),
        "authDomain": os.getenv("FIREBASE_AUTH_DOMAIN", "").strip(),
        "databaseURL": os.getenv("FIREBASE_DATABASE_URL", "").strip(),
        "projectId": os.getenv("FIREBASE_PROJECT_ID", "").strip(),
        "storageBucket": os.getenv("FIREBASE_STORAGE_BUCKET", "").strip(),
        "messagingSenderId": os.getenv("FIREBASE_MESSAGING_SENDER_ID", "").strip(),
        "appId": os.getenv("FIREBASE_APP_ID", "").strip(),
    }


@app.context_processor
def inject_firebase_config():
    """Menyuntikkan konfigurasi Firebase Web SDK ke semua template HTML."""
    return {"firebase_config": _load_firebase_web_config()}


@app.route("/")
def login_page():
    """Menampilkan halaman masuk."""
    return render_template("login.html")


@app.route("/pengendara")
def pengendara_page():
    """Kerangka kosong halaman pengendara untuk verifikasi penjaga halaman."""
    return render_template("pengendara.html")


@app.route("/petugas")
def petugas_page():
    """Kerangka kosong halaman petugas untuk verifikasi penjaga halaman."""
    return render_template("petugas.html")


@app.route("/uji")
def uji_page():
    """Kerangka kosong halaman penguji untuk verifikasi penjaga halaman."""
    return render_template("uji.html")


if __name__ == "__main__":
    port = int(os.getenv("FLASK_PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug)
