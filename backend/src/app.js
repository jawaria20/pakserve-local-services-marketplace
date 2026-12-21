// backend/src/app.js
// Builds the Express application: security, body reading, logging,
// the API routes, the website files and error handling.
// (Starting the server is done separately in server.js.)

const path = require('path');
const express = require('express');
const helmet = require('helmet');

const apiRoutes = require('./routes');
const seoRoutes = require('./routes/seo.routes');
const landingRoutes = require('./routes/landing.routes');
const requestLogger = require('./middleware/requestLogger');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');

const app = express();

// On the live server Nginx sits in front of Node (HTTPS). TRUST_PROXY=1
// lets Express read the visitor's real IP address from Nginx, so the
// rate limits count each visitor separately (Module 15).
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// 1. Security headers. Helmet's Content Security Policy blocks inline
//    <script> code, so all page scripts must be in .js files (CR-19).
app.use(helmet());

// 2. Log every request (method, URL, status, time).
app.use(requestLogger);

// 3. Read JSON request bodies, up to 100 KB.
app.use(express.json({ limit: '100kb' }));

// 4. The API. Frontend and API share one address and port (CR-16),
//    so no CORS setup is needed.
app.use('/api', apiRoutes);

// 5. Unknown /api address -> JSON 404.
app.use('/api', notFound);

// 6. Uploaded images (portfolio photos), e.g. /uploads/portfolio/3f2c….jpg
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { index: false, dotfiles: 'deny' }));

// 7. SEO basics: pages with the site address filled in, robots.txt, sitemap.xml.
app.use(seoRoutes);
app.use(landingRoutes);   // /services/... SEO pages (EN-02)

// 8. The website: files in the frontend folder (Module 6 onward).
app.use(express.static(path.join(__dirname, '..', '..', 'frontend')));

// 9. Every error ends here and becomes one clean JSON response.
app.use(errorHandler);

module.exports = app;
