import os
from dotenv import load_dotenv
from flask import Flask, render_template

load_dotenv()

app = Flask(
    __name__,
    template_folder="web/templates",
    static_folder="web/static",
)
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0


@app.after_request
def disable_client_cache(response):
    """Mencegah cache peramban menahan berkas HTML/JS/CSS versi lama saat pengembangan."""
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    return response


def get_firebase_config() -> dict:
    """Membaca konfigurasi Firebase Web SDK dari environment variables."""
    return {
        "apiKey": os.getenv("FIREBASE_API_KEY", ""),
        "authDomain": os.getenv("FIREBASE_AUTH_DOMAIN", ""),
        "databaseURL": os.getenv("FIREBASE_DATABASE_URL", ""),
        "projectId": os.getenv("FIREBASE_PROJECT_ID", ""),
        "storageBucket": os.getenv("FIREBASE_STORAGE_BUCKET", ""),
        "messagingSenderId": os.getenv("FIREBASE_MESSAGING_SENDER_ID", ""),
        "appId": os.getenv("FIREBASE_APP_ID", ""),
    }


@app.route("/")
def login_page():
    return render_template(
        "login.html",
        page_title="Masuk",
        firebase_config=get_firebase_config(),
    )


@app.route("/pengendara")
def pengendara_page():
    return render_template(
        "pengendara.html",
        page_title="Pengendara",
        firebase_config=get_firebase_config(),
    )


@app.route("/petugas")
def petugas_page():
    return render_template(
        "petugas.html",
        page_title="Petugas",
        firebase_config=get_firebase_config(),
    )


@app.route("/uji")
def uji_page():
    return render_template(
        "uji.html",
        page_title="Simulator Uji",
        firebase_config=get_firebase_config(),
    )


if __name__ == "__main__":
    host = os.getenv("FLASK_HOST", "0.0.0.0")
    port = int(os.getenv("FLASK_PORT", "5001"))
    debug = os.getenv("FLASK_DEBUG", "true").lower() == "true"
    app.run(host=host, port=port, debug=debug)
