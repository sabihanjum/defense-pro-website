# Defense Pro — Domain & Deployment Guide

This project runs on **`server.py`**, a zero-dependency Python 3.10+ backend that provides:
- Multi-threaded static hosting with **HTTP `206` byte-range video streaming**
- **SQLite database** (`data/defense_pro.db`) storing all customer enquiries
- **REST API** (`/api/health`, `/api/solutions`, `/api/enquiries`, `/api/admin/*`)
- **Staff Portal** (`/admin.html`) to view, filter, update status, add notes, delete, and export enquiries as CSV
- Optional **SMTP email alerts** on every new enquiry

---

## 1. Run locally
```bash
python server.py
```
- Public site: `http://127.0.0.1:8000/`
- Staff portal: `http://127.0.0.1:8000/admin.html`
- Health check: `http://127.0.0.1:8000/api/health`

Local credentials live in `.env` (git-ignored). **Set a strong `ADMIN_PASSWORD` and `SECRET_KEY` in `.env` before going live on your domain.**

---

## 2. Configure `.env` for your custom domain
Copy `.env.example` to `.env` on your server and update:
```env
HOST=127.0.0.1
PORT=8000
DOMAIN=https://defensepro.in
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your-strong-unique-password
SECRET_KEY=generate-a-long-random-secret
COOKIE_SECURE=true

# Optional email notifications (Gmail App Password, Zoho, Brevo, Hostinger, etc.)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=you@yourdomain.com
SMTP_PASS=your-app-password
SMTP_FROM=you@yourdomain.com
NOTIFY_EMAIL=sales@yourdomain.com
```
Also update `https://yourdomain.com` in `robots.txt` and `sitemap.xml` to your real domain.

---

## 3. Point your domain DNS
In your domain registrar (GoDaddy, Namecheap, Cloudflare, Hostinger, etc.), add:
- **A record**: `@` → `<YOUR_SERVER_PUBLIC_IP>`
- **CNAME record**: `www` → `<yourdomain.com>` (or A record to the same IP)

---

## 4. Enable HTTPS with Caddy (recommended, easiest)
On an Ubuntu VPS (after installing Caddy):
```caddy
yourdomain.com, www.yourdomain.com {
    reverse_proxy 127.0.0.1:8000
}
```
Caddy automatically obtains and renews free Let's Encrypt SSL certificates.

---

## 5. Run `server.py` continuously with `systemd` (Linux VPS)
Create `/etc/systemd/system/defense-pro.service`:
```ini
[Unit]
Description=Defense Pro Web Server
After=network.target

[Service]
WorkingDirectory=/var/www/defense-pro
ExecStart=/usr/bin/python3 /var/www/defense-pro/server.py
Restart=always
RestartSec=3
Environment=PYTHONUNBUFFERED=1

[Install]
WantedBy=multi-user.target
```
Then enable & start:
```bash
sudo systemctl daemon-reload
sudo systemctl enable --now defense-pro
sudo systemctl status defense-pro
```

---

## API Reference
| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server & SMTP status check |
| `GET` | `/api/solutions` | Public | List solution categories & services |
| `POST` | `/api/enquiries` | Public | Submit a consultation enquiry (rate-limited + honeypot) |
| `POST` | `/api/admin/login` | Public | Sign in to staff portal (HttpOnly signed cookie) |
| `POST` | `/api/admin/logout` | Public | Sign out |
| `GET` | `/api/admin/session` | Public | Check current session status |
| `GET` | `/api/enquiries` | Admin | List/search/filter enquiries + status counts |
| `PATCH` | `/api/enquiries/:id` | Admin | Update status or internal notes |
| `DELETE` | `/api/enquiries/:id` | Admin | Delete an enquiry |
| `GET` | `/api/enquiries/export.csv` | Admin | Export all enquiries as CSV |
