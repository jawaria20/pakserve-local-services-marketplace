# Putting PakServe live (deployment guide)

This guide moves PakServe from the laptop to a real server with a domain and HTTPS.
Nothing here is needed for the classroom demo.

## 1. What you need
- A small Linux VPS (Ubuntu 24.04, 2 GB RAM is enough to start), for example from a Pakistani or international host.
- A domain name (for example `pakserve.pk`) pointing to the server's IP address (DNS "A" record).
- An email sending service (SMTP), for example Brevo, Zoho Mail or a Gmail account with an App Password.
- Later, for real online payments: a JazzCash and/or Easypaisa **merchant account** (business documents needed).

## 2. Install on the server
```bash
# Node.js 26 LTS, MySQL 8.4, Nginx, Git
sudo apt update && sudo apt install -y nginx git
# install Node 26 (nodesource) and MySQL 8.4 (dev.mysql.com apt repo), then:
git clone https://github.com/jawaria20/pakserve-local-services-marketplace.git /srv/pakserve
cd /srv/pakserve/backend && npm ci --omit=dev
```
Create the database exactly as in `database/README.md` (schema.sql, the `pakserve_app` user with its own strong password, seed.sql),
then `npm run db:migrate`. **Do not load the demo data on the live server.** Create the admin with `npm run admin:create`.

## 3. backend/.env on the live server (never commit this file)
```
NODE_ENV=production
PORT=5000
APP_URL=https://pakserve.pk
TRUST_PROXY=1
DB_HOST=localhost
DB_PORT=3306
DB_USER=pakserve_app
DB_PASSWORD=<strong password>
DB_NAME=pakserve_db
JWT_SECRET=<64 random characters>
SMTP_HOST=<from your email service>
SMTP_PORT=587
SMTP_USER=<from your email service>
SMTP_PASSWORD=<from your email service>
MAIL_FROM=PakServe <no-reply@pakserve.pk>
PAYMENT_MODE=off            # cash only until a merchant account is connected
PLATFORM_FEE_PERCENT=10
```
With `NODE_ENV=production` the login cookie is sent only over HTTPS, and online payment stays off unless `PAYMENT_MODE` says otherwise.
`PAYMENT_MODE=sandbox` must **not** be used on a public site.

## 4. Keep it running (PM2) and add HTTPS (Nginx + Let's Encrypt)
```bash
sudo npm i -g pm2
cd /srv/pakserve/backend && pm2 start "npm start" --name pakserve && pm2 save && pm2 startup
```
`/etc/nginx/sites-available/pakserve`:
```
server {
  server_name pakserve.pk www.pakserve.pk;
  client_max_body_size 3m;
  location / { proxy_pass http://127.0.0.1:5000; proxy_set_header Host $host;
               proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto $scheme; }
}
```
```bash
sudo ln -s /etc/nginx/sites-available/pakserve /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d pakserve.pk -d www.pakserve.pk
```

## 5. Daily backup (database + photos), kept 7 days
`crontab -e`:
```
30 2 * * * mysqldump --single-transaction pakserve_db | gzip > /srv/backups/db-$(date +\%F).sql.gz && tar czf /srv/backups/uploads-$(date +\%F).tgz -C /srv/pakserve/backend uploads && find /srv/backups -mtime +7 -delete
```
Test a restore once a month with `database/verify-restore.sql` (see database/README.md).

## 6. Check after going live
- `https://pakserve.pk/api/health` shows `"database":"connected"`; `http://` redirects to `https://`.
- Register with a real email: the verification email arrives in the inbox.
- `https://pakserve.pk/sitemap.xml` opens; submit it in Google Search Console.
- Admin dashboard → Payments shows "Online payment is switched off" until the merchant account is ready.

## 7. Real JazzCash / Easypaisa later
Only `backend/src/utils/payment-gateway.js` talks to the payment company. Replace the sandbox part of `charge()` with the
company's API (merchant ID, password and hash key go **only** in `.env`), test with their sandbox, then set `PAYMENT_MODE=live`.
