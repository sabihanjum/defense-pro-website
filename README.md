# Defense Pro Website

Full-stack website for **Defense Pro** (`https://defensepro.in`) — showcasing Automotive, Home & Lifestyle, and Motorcycle protection services with a custom Python backend, SQLite enquiry database, and Staff Portal.

## Included
- **Frontend:** `index.html`, `solution.html`, `styles.css`, `script.js` — responsive pages, PDF brand logo, 7-slide looping showcase carousel, pre-filled consultation triggers, Hyderabad & Bangalore Google Maps links.
- **Backend (`server.py`):** Zero-dependency Python 3.10+ HTTP server with HTTP `206` byte-range video streaming, SQLite database (`data/defense_pro.db`, WAL mode), REST API, rate limiting, honeypot spam protection, optional SMTP email alerts, PBKDF2-HMAC + HMAC-signed `HttpOnly` cookie sessions.
- **Staff Portal (`/admin.html`):** Enquiries dashboard with stats, search/status/category filters, inline status updates, internal notes, delete, and formula-safe CSV export.
- **Deployment & SEO:** `DEPLOY.md`, `.env.example`, `robots.txt`, `sitemap.xml`.

## Run locally
```bash
cp .env.example .env
# Edit .env and set a strong ADMIN_PASSWORD and SECRET_KEY
python server.py
```
- Public site: `http://127.0.0.1:8000/`
- Staff portal: `http://127.0.0.1:8000/admin.html`
- Health check: `http://127.0.0.1:8000/api/health`

## Media note
Large `.mp4` / `.mov` videos (~1 GB total, including files over GitHub's 100 MB limit) are excluded via `.gitignore`. Upload the video folders directly to `/var/www/defense-pro` on your VPS via SFTP/`scp` when deploying.

See **[DEPLOY.md](DEPLOY.md)** for full domain, DNS, Caddy HTTPS, `systemd`, and SMTP setup steps.
