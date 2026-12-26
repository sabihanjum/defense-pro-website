#!/usr/bin/env python3
"""
Defense Pro — Production-ready zero-dependency backend server.

Features:
- Multi-threaded static hosting with true HTTP 206 byte-range video streaming
- SQLite database (data/defense_pro.db) with WAL mode for enquiries & audit fields
- REST API for enquiry submission, listing, filtering, status/notes updates, deletion, and CSV export
- Secure admin auth (PBKDF2-HMAC + HMAC-SHA256 signed HttpOnly cookies)
- Optional SMTP email notification on new enquiries (configured via .env)
- Rate limiting, honeypot spam protection, security headers, and path-traversal protection

Usage:
    python server.py
"""

from __future__ import annotations

import base64
import csv
import datetime as dt
import hashlib
import hmac
import io
import json
import mimetypes
import os
import re
import secrets
import smtplib
import sqlite3
import threading
import time
from email.message import EmailMessage
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / "data"
DB_PATH = DATA_DIR / "defense_pro.db"

# Ensure extra MIME types for modern web assets and video formats
mimetypes.add_type("video/mp4", ".mp4")
mimetypes.add_type("video/mp4", ".MP4")
mimetypes.add_type("video/quicktime", ".mov")
mimetypes.add_type("video/quicktime", ".MOV")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/javascript; charset=utf-8", ".js")
mimetypes.add_type("text/css; charset=utf-8", ".css")
mimetypes.add_type("text/html; charset=utf-8", ".html")
mimetypes.add_type("application/xml; charset=utf-8", ".xml")


def load_dotenv(path: Path) -> None:
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        key = key.strip()
        val = val.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = val


load_dotenv(ROOT / ".env")

HOST = os.environ.get("HOST", "127.0.0.1")
PORT = int(os.environ.get("PORT", "8000"))
DOMAIN = os.environ.get("DOMAIN", f"http://{HOST}:{PORT}").rstrip("/")
ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "")
_GENERATED_PASSWORD = False
if not ADMIN_PASSWORD:
    ADMIN_PASSWORD = secrets.token_urlsafe(12)
    _GENERATED_PASSWORD = True
SECRET_KEY = os.environ.get("SECRET_KEY") or secrets.token_urlsafe(48)
COOKIE_SECURE = os.environ.get("COOKIE_SECURE", "false").lower() in {"1", "true", "yes"}
SESSION_COOKIE_NAME = "dp_session"
SESSION_TTL_SECONDS = 60 * 60 * 12  # 12 hours

SMTP_HOST = os.environ.get("SMTP_HOST", "").strip()
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587") or "587")
SMTP_USER = os.environ.get("SMTP_USER", "").strip()
SMTP_PASS = os.environ.get("SMTP_PASS", "").strip()
SMTP_FROM = os.environ.get("SMTP_FROM", "").strip() or SMTP_USER
NOTIFY_EMAIL = os.environ.get("NOTIFY_EMAIL", "").strip()

VALID_STATUSES = {"new", "contacted", "scheduled", "completed", "archived"}
VALID_INTERESTS = {"Automotive", "Home & lifestyle", "Motorcycle", "Something else"}

# Salted hash of admin password computed once on startup
_PW_SALT = secrets.token_bytes(16)
_PW_HASH = hashlib.pbkdf2_hmac("sha256", ADMIN_PASSWORD.encode("utf-8"), _PW_SALT, 120_000)

# Files and directories that must never be served publicly
BLOCKED_TOP_LEVEL = {
    ".env",
    ".env.example",
    ".gitignore",
    "server.py",
    "data",
    "__pycache__",
    "deploy.md",
    "requirements.txt",
}
BLOCKED_EXTENSIONS = {".db", ".db-wal", ".db-shm", ".db-journal", ".sqlite", ".sqlite3", ".py", ".pyc", ".env"}

# In-memory sliding-window rate limiter
_rate_lock = threading.Lock()
_rate_buckets: dict[str, list[float]] = {}

SOLUTIONS_SUMMARY = [
    {
        "slug": "automotive",
        "title": "Automotive protection",
        "category": "Automotive",
        "url": "/solution.html?category=automotive",
        "services": [
            "Paint Protection Film (PPF)",
            "Ceramic Shield Coating",
            "Sunroof Protection Film (TPU-Ice R+)",
            "Windshield Protection Film",
            "Leather Protection",
            "Customise Car Designs",
            "Pre-Cut Interior Protection",
        ],
    },
    {
        "slug": "home",
        "title": "Home & lifestyle",
        "category": "Home & lifestyle",
        "url": "/solution.html?category=home",
        "services": [
            "Surface & Marble PPF",
            "Nano Coating",
            "Leather Protection (Sofa, Bags & Shoes)",
            "Window Film",
            "Privacy & Daylight",
        ],
    },
    {
        "slug": "motorcycle",
        "title": "Motorcycle protection",
        "category": "Motorcycle",
        "url": "/solution.html?category=motorcycle",
        "services": [
            "Motorcycle Premium Paint Protection Film",
            "Customise Bike Designs",
            "Coverage Planning",
            "Installation & Care",
        ],
    },
]

_db_lock = threading.Lock()


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA busy_timeout=5000;")
    return conn


def init_db() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with _db_lock:
        conn = get_db()
        try:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS enquiries (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    reference TEXT UNIQUE NOT NULL,
                    name TEXT NOT NULL,
                    phone TEXT NOT NULL,
                    email TEXT NOT NULL DEFAULT '',
                    interest TEXT NOT NULL,
                    service_detail TEXT NOT NULL DEFAULT '',
                    message TEXT NOT NULL DEFAULT '',
                    source_page TEXT NOT NULL DEFAULT '/',
                    status TEXT NOT NULL DEFAULT 'new',
                    notes TEXT NOT NULL DEFAULT '',
                    client_ip TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute("CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries(status)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries(created_at DESC)")
            conn.commit()
        finally:
            conn.close()


def utc_now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def check_rate_limit(key: str, limit: int, window_seconds: int) -> bool:
    now = time.monotonic()
    with _rate_lock:
        hits = [t for t in _rate_buckets.get(key, []) if now - t < window_seconds]
        if len(hits) >= limit:
            _rate_buckets[key] = hits
            return False
        hits.append(now)
        _rate_buckets[key] = hits
        return True


def verify_admin_credentials(username: str, password: str) -> bool:
    user_ok = hmac.compare_digest(username.encode("utf-8"), ADMIN_USERNAME.encode("utf-8"))
    pw_hash = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), _PW_SALT, 120_000)
    pw_ok = hmac.compare_digest(pw_hash, _PW_HASH)
    return user_ok and pw_ok


def create_session_token(username: str) -> str:
    payload = {
        "u": username,
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
        "nonce": secrets.token_hex(8),
    }
    raw = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).rstrip(b"=")
    sig = hmac.new(SECRET_KEY.encode("utf-8"), raw, hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=")
    return f"{raw.decode('ascii')}.{sig_b64.decode('ascii')}"


def verify_session_token(token: str) -> str | None:
    if not token or "." not in token:
        return None
    try:
        raw_str, sig_str = token.split(".", 1)
        raw = raw_str.encode("ascii")
        expected = hmac.new(SECRET_KEY.encode("utf-8"), raw, hashlib.sha256).digest()
        expected_b64 = base64.urlsafe_b64encode(expected).rstrip(b"=").decode("ascii")
        if not hmac.compare_digest(sig_str, expected_b64):
            return None
        padded = raw_str + "=" * (-len(raw_str) % 4)
        payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return str(payload.get("u", ""))
    except Exception:
        return None


def csv_safe(value: Any) -> str:
    text = str(value or "")
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + text
    return text


def send_email_notification(enquiry: dict[str, Any]) -> None:
    if not (SMTP_HOST and NOTIFY_EMAIL):
        return
    try:
        msg = EmailMessage()
        msg["Subject"] = f"[Defense Pro] New Enquiry {enquiry['reference']} — {enquiry['interest']}"
        msg["From"] = SMTP_FROM or NOTIFY_EMAIL
        msg["To"] = NOTIFY_EMAIL
        if enquiry.get("email"):
            msg["Reply-To"] = enquiry["email"]
        body = (
            f"New consultation enquiry received on Defense Pro ({DOMAIN})\n\n"
            f"Reference: {enquiry['reference']}\n"
            f"Name:      {enquiry['name']}\n"
            f"Phone:     {enquiry['phone']}\n"
            f"Email:     {enquiry.get('email') or '—'}\n"
            f"Category:  {enquiry['interest']}\n"
            f"Service:   {enquiry.get('service_detail') or '—'}\n"
            f"Source:    {enquiry.get('source_page') or '/'}\n"
            f"Message:\n{enquiry.get('message') or '—'}\n\n"
            f"Manage this enquiry in the admin portal: {DOMAIN}/admin.html\n"
        )
        msg.set_content(body)
        if SMTP_PORT == 465:
            with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=15) as server:
                if SMTP_USER and SMTP_PASS:
                    server.login(SMTP_USER, SMTP_PASS)
                server.send_message(msg)
        else:
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as server:
                server.starttls()
                if SMTP_USER and SMTP_PASS:
                    server.login(SMTP_USER, SMTP_PASS)
                server.send_message(msg)
    except Exception as exc:
        print(f"[SMTP warning] Failed to send notification for {enquiry.get('reference')}: {exc}")


class DefenseProHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "DefensePro/1.0"
    timeout = 30

    def handle_one_request(self) -> None:
        try:
            super().handle_one_request()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError):
            self.close_connection = True

    def log_message(self, format: str, *args: Any) -> None:
        # Clean concise access logging
        print(f"[{dt.datetime.now().strftime('%H:%M:%S')}] {self.address_string()} {format % args}")

    def client_ip(self) -> str:
        forwarded = self.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        return forwarded or self.client_address[0]

    def send_security_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")

    def send_json(self, payload: dict[str, Any] | list[Any], status: int = 200, extra_headers: list[tuple[str, str]] | None = None) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_security_headers()
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def read_json_body(self, max_bytes: int = 65_536) -> dict[str, Any] | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None
        if length < 0 or length > max_bytes:
            return None
        raw = self.rfile.read(length) if length else b"{}"
        try:
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return None
        return data if isinstance(data, dict) else None

    def get_session_user(self) -> str | None:
        raw_cookie = self.headers.get("Cookie", "")
        if not raw_cookie:
            return None
        cookie = SimpleCookie()
        try:
            cookie.load(raw_cookie)
        except Exception:
            return None
        morsel = cookie.get(SESSION_COOKIE_NAME)
        if not morsel:
            return None
        return verify_session_token(morsel.value)

    def require_admin(self) -> str | None:
        user = self.get_session_user()
        if not user:
            self.send_json({"ok": False, "error": "Authentication required."}, HTTPStatus.UNAUTHORIZED)
            return None
        return user

    # -------- HTTP verbs --------

    def do_HEAD(self) -> None:
        self._dispatch()

    def do_GET(self) -> None:
        self._dispatch()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        if path == "/api/enquiries":
            self.handle_create_enquiry()
        elif path == "/api/admin/login":
            self.handle_admin_login()
        elif path == "/api/admin/logout":
            self.handle_admin_logout()
        else:
            self.send_json({"ok": False, "error": "Not found."}, HTTPStatus.NOT_FOUND)

    def do_PATCH(self) -> None:
        parsed = urlparse(self.path)
        match = re.fullmatch(r"/api/enquiries/(\d+)", parsed.path.rstrip("/"))
        if match:
            self.handle_update_enquiry(int(match.group(1)))
        else:
            self.send_json({"ok": False, "error": "Not found."}, HTTPStatus.NOT_FOUND)

    def do_DELETE(self) -> None:
        parsed = urlparse(self.path)
        match = re.fullmatch(r"/api/enquiries/(\d+)", parsed.path.rstrip("/"))
        if match:
            self.handle_delete_enquiry(int(match.group(1)))
        else:
            self.send_json({"ok": False, "error": "Not found."}, HTTPStatus.NOT_FOUND)

    def _dispatch(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        norm = path.rstrip("/") or "/"

        if norm == "/api/health":
            self.send_json({"ok": True, "service": "defense-pro", "time": utc_now_iso(), "smtpConfigured": bool(SMTP_HOST and NOTIFY_EMAIL)})
            return
        if norm == "/api/solutions":
            self.send_json({"ok": True, "solutions": SOLUTIONS_SUMMARY})
            return
        sol_match = re.fullmatch(r"/api/solutions/([a-z0-9-]+)", norm)
        if sol_match:
            slug = sol_match.group(1)
            found = next((s for s in SOLUTIONS_SUMMARY if s["slug"] == slug), None)
            if not found:
                self.send_json({"ok": False, "error": "Solution not found."}, HTTPStatus.NOT_FOUND)
            else:
                self.send_json({"ok": True, "solution": found})
            return
        if norm == "/api/admin/session":
            user = self.get_session_user()
            self.send_json({"ok": True, "authenticated": bool(user), "username": user or None})
            return
        if norm == "/api/enquiries":
            self.handle_list_enquiries(parse_qs(parsed.query))
            return
        if norm == "/api/enquiries/export.csv":
            self.handle_export_csv()
            return
        if norm.startswith("/api/"):
            self.send_json({"ok": False, "error": "API endpoint not found."}, HTTPStatus.NOT_FOUND)
            return

        # Clean route aliases for domain friendliness
        aliases = {
            "/": "/index.html",
            "/home": "/index.html",
            "/solutions": "/solution.html",
            "/admin": "/admin.html",
        }
        target_path = aliases.get(norm, path)
        self.serve_static(target_path)

    # -------- API handlers --------

    def handle_create_enquiry(self) -> None:
        ip = self.client_ip()
        if not check_rate_limit(f"enq:{ip}", limit=12, window_seconds=300):
            self.send_json({"ok": False, "error": "Too many enquiries sent recently. Please wait a few minutes and try again."}, HTTPStatus.TOO_MANY_REQUESTS)
            return

        data = self.read_json_body()
        if data is None:
            self.send_json({"ok": False, "error": "Invalid JSON request body."}, HTTPStatus.BAD_REQUEST)
            return

        # Honeypot spam trap — silently pretend success to bots
        if str(data.get("website", "")).strip():
            self.send_json({"ok": True, "reference": "DP-RECEIVED", "message": "Thank you! Our team will contact you shortly."}, HTTPStatus.CREATED)
            return

        name = re.sub(r"\s+", " ", str(data.get("name", ""))).strip()
        phone = re.sub(r"\s+", " ", str(data.get("phone", ""))).strip()
        email = str(data.get("email", "")).strip()
        interest = str(data.get("interest", "")).strip()
        service_detail = re.sub(r"\s+", " ", str(data.get("serviceDetail", data.get("service_detail", "")))).strip()
        message = str(data.get("message", "")).strip()
        source_page = str(data.get("sourcePage", data.get("source_page", "/"))).strip()[:200]

        if len(name) < 2 or len(name) > 100:
            self.send_json({"ok": False, "error": "Please enter your name (2–100 characters)."}, HTTPStatus.BAD_REQUEST)
            return

        digits = re.sub(r"\D", "", phone)
        if len(digits) < 7 or len(digits) > 15:
            self.send_json({"ok": False, "error": "Please enter a valid phone number (7–15 digits)."}, HTTPStatus.BAD_REQUEST)
            return

        if email and (len(email) > 150 or not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email)):
            self.send_json({"ok": False, "error": "Please enter a valid email address or leave it blank."}, HTTPStatus.BAD_REQUEST)
            return

        if interest not in VALID_INTERESTS:
            self.send_json({"ok": False, "error": "Please select a solution category."}, HTTPStatus.BAD_REQUEST)
            return

        if len(service_detail) > 160 or len(message) > 2000:
            self.send_json({"ok": False, "error": "Your message is too long. Please keep it under 2000 characters."}, HTTPStatus.BAD_REQUEST)
            return

        now = utc_now_iso()
        year = dt.datetime.now(dt.timezone.utc).year
        temp_ref = f"TMP-{secrets.token_hex(6)}"

        with _db_lock:
            conn = get_db()
            try:
                cur = conn.execute(
                    """
                    INSERT INTO enquiries (reference, name, phone, email, interest, service_detail, message, source_page, status, notes, client_ip, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', '', ?, ?, ?)
                    """,
                    (temp_ref, name, phone, email, interest, service_detail, message, source_page, ip, now, now),
                )
                enq_id = cur.lastrowid
                reference = f"DP-{year}-{enq_id:04d}"
                conn.execute("UPDATE enquiries SET reference = ? WHERE id = ?", (reference, enq_id))
                conn.commit()
            finally:
                conn.close()

        enquiry = {
            "id": enq_id,
            "reference": reference,
            "name": name,
            "phone": phone,
            "email": email,
            "interest": interest,
            "service_detail": service_detail,
            "message": message,
            "source_page": source_page,
            "status": "new",
            "created_at": now,
        }

        if SMTP_HOST and NOTIFY_EMAIL:
            threading.Thread(target=send_email_notification, args=(enquiry,), daemon=True).start()

        self.send_json(
            {
                "ok": True,
                "id": enq_id,
                "reference": reference,
                "message": f"Thank you, {name}! Your enquiry ({reference}) has been saved. Our team will reach out shortly.",
            },
            HTTPStatus.CREATED,
        )

    def handle_admin_login(self) -> None:
        ip = self.client_ip()
        if not check_rate_limit(f"login:{ip}", limit=10, window_seconds=300):
            self.send_json({"ok": False, "error": "Too many login attempts. Please wait a few minutes."}, HTTPStatus.TOO_MANY_REQUESTS)
            return

        data = self.read_json_body()
        if data is None:
            self.send_json({"ok": False, "error": "Invalid JSON body."}, HTTPStatus.BAD_REQUEST)
            return

        username = str(data.get("username", "")).strip()
        password = str(data.get("password", ""))
        if not verify_admin_credentials(username, password):
            self.send_json({"ok": False, "error": "Invalid username or password."}, HTTPStatus.UNAUTHORIZED)
            return

        token = create_session_token(username)
        cookie_parts = [
            f"{SESSION_COOKIE_NAME}={token}",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            f"Max-Age={SESSION_TTL_SECONDS}",
        ]
        if COOKIE_SECURE:
            cookie_parts.append("Secure")
        self.send_json({"ok": True, "username": username}, HTTPStatus.OK, [("Set-Cookie", "; ".join(cookie_parts))])

    def handle_admin_logout(self) -> None:
        cookie_parts = [
            f"{SESSION_COOKIE_NAME}=",
            "Path=/",
            "HttpOnly",
            "SameSite=Lax",
            "Max-Age=0",
        ]
        if COOKIE_SECURE:
            cookie_parts.append("Secure")
        self.send_json({"ok": True}, HTTPStatus.OK, [("Set-Cookie", "; ".join(cookie_parts))])

    def handle_list_enquiries(self, query: dict[str, list[str]]) -> None:
        if not self.require_admin():
            return
        status_filter = (query.get("status", [""])[0] or "").strip().lower()
        interest_filter = (query.get("interest", [""])[0] or "").strip()
        search = (query.get("q", [""])[0] or "").strip()

        where = []
        params: list[Any] = []
        if status_filter and status_filter in VALID_STATUSES:
            where.append("status = ?")
            params.append(status_filter)
        if interest_filter and interest_filter in VALID_INTERESTS:
            where.append("interest = ?")
            params.append(interest_filter)
        if search:
            like = f"%{search}%"
            where.append("(reference LIKE ? OR name LIKE ? OR phone LIKE ? OR email LIKE ? OR service_detail LIKE ? OR message LIKE ?)")
            params.extend([like] * 6)

        where_sql = f"WHERE {' AND '.join(where)}" if where else ""

        with _db_lock:
            conn = get_db()
            try:
                rows = conn.execute(
                    f"SELECT id, reference, name, phone, email, interest, service_detail, message, source_page, status, notes, created_at, updated_at FROM enquiries {where_sql} ORDER BY id DESC LIMIT 500",
                    params,
                ).fetchall()
                counts_rows = conn.execute("SELECT status, COUNT(*) AS cnt FROM enquiries GROUP BY status").fetchall()
                total = conn.execute("SELECT COUNT(*) FROM enquiries").fetchone()[0]
            finally:
                conn.close()

        counts = {s: 0 for s in VALID_STATUSES}
        for r in counts_rows:
            counts[r["status"]] = r["cnt"]

        self.send_json(
            {
                "ok": True,
                "enquiries": [dict(r) for r in rows],
                "counts": {"total": total, **counts},
            }
        )

    def handle_update_enquiry(self, enquiry_id: int) -> None:
        if not self.require_admin():
            return
        data = self.read_json_body()
        if data is None:
            self.send_json({"ok": False, "error": "Invalid JSON body."}, HTTPStatus.BAD_REQUEST)
            return

        fields = []
        params: list[Any] = []
        if "status" in data:
            status = str(data["status"]).strip().lower()
            if status not in VALID_STATUSES:
                self.send_json({"ok": False, "error": "Invalid status value."}, HTTPStatus.BAD_REQUEST)
                return
            fields.append("status = ?")
            params.append(status)
        if "notes" in data:
            notes = str(data["notes"]).strip()[:2000]
            fields.append("notes = ?")
            params.append(notes)

        if not fields:
            self.send_json({"ok": False, "error": "No valid fields to update."}, HTTPStatus.BAD_REQUEST)
            return

        now = utc_now_iso()
        fields.append("updated_at = ?")
        params.append(now)
        params.append(enquiry_id)

        with _db_lock:
            conn = get_db()
            try:
                cur = conn.execute(f"UPDATE enquiries SET {', '.join(fields)} WHERE id = ?", params)
                if cur.rowcount == 0:
                    conn.rollback()
                    self.send_json({"ok": False, "error": "Enquiry not found."}, HTTPStatus.NOT_FOUND)
                    return
                row = conn.execute(
                    "SELECT id, reference, name, phone, email, interest, service_detail, message, source_page, status, notes, created_at, updated_at FROM enquiries WHERE id = ?",
                    (enquiry_id,),
                ).fetchone()
                conn.commit()
            finally:
                conn.close()

        self.send_json({"ok": True, "enquiry": dict(row)})

    def handle_delete_enquiry(self, enquiry_id: int) -> None:
        if not self.require_admin():
            return
        with _db_lock:
            conn = get_db()
            try:
                cur = conn.execute("DELETE FROM enquiries WHERE id = ?", (enquiry_id,))
                conn.commit()
                deleted = cur.rowcount
            finally:
                conn.close()
        if not deleted:
            self.send_json({"ok": False, "error": "Enquiry not found."}, HTTPStatus.NOT_FOUND)
            return
        self.send_json({"ok": True, "deletedId": enquiry_id})

    def handle_export_csv(self) -> None:
        if not self.require_admin():
            return
        with _db_lock:
            conn = get_db()
            try:
                rows = conn.execute(
                    "SELECT reference, name, phone, email, interest, service_detail, message, status, notes, source_page, created_at, updated_at FROM enquiries ORDER BY id DESC"
                ).fetchall()
            finally:
                conn.close()

        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Reference", "Name", "Phone", "Email", "Category", "Service Detail", "Message", "Status", "Notes", "Source Page", "Created At", "Updated At"])
        for r in rows:
            writer.writerow([csv_safe(v) for v in r])
        data = buf.getvalue().encode("utf-8-sig")

        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", 'attachment; filename="defense-pro-enquiries.csv"')
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_security_headers()
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    # -------- Static & HTTP 206 video streaming --------

    def serve_static(self, raw_path: str) -> None:
        rel = unquote(raw_path).lstrip("/")
        if not rel:
            rel = "index.html"

        # Block sensitive paths and hidden files
        first_part = rel.split("/", 1)[0].lower()
        if first_part in BLOCKED_TOP_LEVEL or any(part.startswith(".") for part in rel.split("/")):
            self.send_json({"ok": False, "error": "Forbidden."}, HTTPStatus.FORBIDDEN)
            return

        candidate = (ROOT / rel).resolve()
        try:
            candidate.relative_to(ROOT)
        except ValueError:
            self.send_json({"ok": False, "error": "Forbidden."}, HTTPStatus.FORBIDDEN)
            return

        if candidate.is_dir():
            candidate = candidate / "index.html"

        if not candidate.is_file() or candidate.suffix.lower() in BLOCKED_EXTENSIONS:
            self.send_response(HTTPStatus.NOT_FOUND)
            body = (
                b"<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
                b"<title>Page not found | Defense Pro</title>"
                b"<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#131918;color:#fff;font-family:system-ui,sans-serif;text-align:center;padding:24px}a{display:inline-block;margin-top:20px;padding:12px 22px;background:#73d5c1;color:#131918;text-decoration:none;font-weight:700}</style>"
                b"</head><body><main><h1>404</h1><p>We couldn't find that page.</p><a href='/'>Back to Defense Pro</a></main></body></html>"
            )
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_security_headers()
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
            return

        file_size = candidate.stat().st_size
        mime_type, _ = mimetypes.guess_type(str(candidate))
        content_type = mime_type or "application/octet-stream"
        is_media = content_type.startswith(("video/", "audio/"))
        is_code = candidate.suffix.lower() in {".html", ".css", ".js", ".xml", ".txt"}

        range_header = self.headers.get("Range")
        start = 0
        end = file_size - 1
        status = HTTPStatus.OK

        if range_header and range_header.startswith("bytes=") and file_size > 0:
            range_spec = range_header[6:].split(",", 1)[0].strip()
            match = re.fullmatch(r"(\d*)-(\d*)", range_spec)
            if match:
                s_str, e_str = match.groups()
                if s_str and e_str:
                    start = int(s_str)
                    end = min(int(e_str), file_size - 1)
                elif s_str:
                    start = int(s_str)
                    end = file_size - 1
                elif e_str:
                    suffix_len = int(e_str)
                    start = max(0, file_size - suffix_len)
                    end = file_size - 1
                if start >= file_size or start > end:
                    self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    self.send_header("Content-Range", f"bytes */{file_size}")
                    self.send_header("Content-Length", "0")
                    self.end_headers()
                    return
                status = HTTPStatus.PARTIAL_CONTENT

        length = end - start + 1 if file_size > 0 else 0

        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        if status == HTTPStatus.PARTIAL_CONTENT:
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        if is_media:
            self.send_header("Cache-Control", "public, max-age=86400")
        elif is_code:
            self.send_header("Cache-Control", "no-cache")
        else:
            self.send_header("Cache-Control", "public, max-age=3600")
        self.send_security_headers()
        self.end_headers()

        if self.command == "HEAD" or length == 0:
            return

        try:
            with candidate.open("rb") as f:
                f.seek(start)
                remaining = length
                chunk_size = 256 * 1024  # 256 KB chunks for snappy video seeking
                while remaining > 0:
                    data = f.read(min(chunk_size, remaining))
                    if not data:
                        break
                    self.wfile.write(data)
                    remaining -= len(data)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass


class DefenseProServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True
    request_queue_size = 64

    def handle_error(self, request: Any, client_address: Any) -> None:
        import sys
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, TimeoutError)):
            return
        super().handle_error(request, client_address)


def main() -> None:
    init_db()
    server = DefenseProServer((HOST, PORT), DefenseProHandler)
    print(f"Defense Pro backend running at http://{HOST}:{PORT}/")
    print(f"  Public site:  http://{HOST}:{PORT}/")
    print(f"  Admin portal: http://{HOST}:{PORT}/admin.html  (user: {ADMIN_USERNAME})")
    if _GENERATED_PASSWORD:
        print(f"  [!] ADMIN_PASSWORD not set in .env — temporary password: {ADMIN_PASSWORD}")
    print(f"  Health check: http://{HOST}:{PORT}/api/health")
    print(f"  Database:     {DB_PATH}")
    print(f"  SMTP alerts:  {'enabled -> ' + NOTIFY_EMAIL if SMTP_HOST and NOTIFY_EMAIL else 'not configured (optional, see .env.example)'}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Defense Pro server.")
        server.server_close()


if __name__ == "__main__":
    main()
