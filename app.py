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


@app.route("/")
def index():
    """Menampilkan halaman awal kosong pada Fase 0 sebelum layar masuk dibangun."""
    return render_template("index.html")


if __name__ == "__main__":
    port = int(os.getenv("FLASK_PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "false").lower() == "true"
    app.run(host="0.0.0.0", port=port, debug=debug)
