const express = require('express');
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 18924;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DOCS_FILE = path.join(DATA_DIR, 'documents.json');
const LOGO_FILE = path.join(__dirname, 'wasltech-logo-new.png');
const AUTH_USER = 'Omerr3112@gmail.com';
const AUTH_PASSWORD = 'Blackfox36465';
const AUTH_COOKIE = 'wasltech_auth';
const sessions = new Map();

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true }));

function ensureDataStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DOCS_FILE)) fs.writeFileSync(DOCS_FILE, '[]', 'utf8');
}

function readDocs() {
  ensureDataStore();
  try {
    const raw = fs.readFileSync(DOCS_FILE, 'utf8');
    const docs = JSON.parse(raw);
    return Array.isArray(docs) ? docs : [];
  } catch (error) {
    console.error('Failed to read documents store:', error);
    return [];
  }
}

function writeDocs(docs) {
  ensureDataStore();
  fs.writeFileSync(DOCS_FILE, JSON.stringify(docs, null, 2), 'utf8');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return header.split(';').reduce((acc, part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return acc;
    const key = part.slice(0, idx).trim();
    const value = decodeURIComponent(part.slice(idx + 1).trim());
    acc[key] = value;
    return acc;
  }, {});
}

function getAuthToken(req) {
  return parseCookies(req)[AUTH_COOKIE] || '';
}

function isAuthenticated(req) {
  const token = getAuthToken(req);
  return token && sessions.has(token);
}

function requireAuth(req, res, next) {
  if (isAuthenticated(req)) return next();
  if (req.path.startsWith('/api/')) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return res.redirect('/login');
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNumber(num = 0) {
  const value = Number(num) || 0;
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function normalizeDate(dateValue = '') {
  return dateValue ? escapeHtml(dateValue) : '';
}

function loadTemplate(type) {
  const templateName = type === 'invoice' ? 'invoice-template.html' : 'quotation-template.html';
  const filePath = path.join(PUBLIC_DIR, templateName);
  return fs.readFileSync(filePath, 'utf8');
}

function buildItemsHtml(data) {
  const items = Array.isArray(data.items) ? data.items : [];
  if (!items.length) {
    return `<tr><td colspan="5" class="empty-state">No items added</td></tr>`;
  }

  return items.map((item, index) => {
    const qty = Number(item.qty) || 1;
    const price = Number(item.price) || 0;
    const total = qty * price;
    return `
      <tr>
        <td class="col-num">${String(index + 1).padStart(2, '0')}</td>
        <td class="col-desc">${escapeHtml(item.description || '')}</td>
        <td class="col-qty">${qty}</td>
        <td class="col-price">${escapeHtml(formatNumber(price))}</td>
        <td class="col-total">${escapeHtml(formatNumber(total))}</td>
      </tr>
    `;
  }).join('');
}

function buildTermsHtml(data) {
  const terms = Array.isArray(data.terms) ? data.terms : [];
  if (!terms.length) {
    return '<li>All prices are quoted in Saudi Riyals (SAR).</li>';
  }
  return terms.map(term => `<li>${escapeHtml(term)}</li>`).join('');
}

function buildHTML(data = {}) {
  const type = data.docType === 'invoice' ? 'invoice' : 'quotation';
  const template = loadTemplate(type);
  const total = Number(data.total) || 0;
  const subtotal = Number(data.subtotal) || 0;
  const taxAmount = Number(data.taxAmount) || 0;
  const discount = Number(data.discount) || 0;
  const taxRate = data.taxRate ?? '15';

  const replacements = {
    '{{DOC_TITLE}}': type === 'invoice' ? 'INVOICE' : 'QUOTATION',
    '{{DOC_TYPE_UPPER}}': type === 'invoice' ? 'INVOICE' : 'QUOTATION',
    '{{DOC_NO}}': escapeHtml(data.docNo || ''),
    '{{DOC_DATE}}': escapeHtml(normalizeDate(data.docDate || '')),
    '{{VALIDITY}}': escapeHtml(data.validity || '30 Days'),
    '{{DUE_DATE}}': escapeHtml(normalizeDate(data.dueDate || '')),
    '{{COMPANY_NAME}}': escapeHtml(data.companyName || 'WaslTech'),
    '{{COMPANY_ADDRESS}}': escapeHtml(data.companyAddress || ''),
    '{{COMPANY_CITY}}': escapeHtml(data.companyCity || ''),
    '{{COMPANY_NATIONAL}}': escapeHtml(data.companyNational || ''),
    '{{COMPANY_PHONE}}': escapeHtml(data.companyPhone || ''),
    '{{COMPANY_EMAIL}}': escapeHtml(data.companyEmail || ''),
    '{{COMPANY_WEB}}': escapeHtml(data.companyWeb || ''),
    '{{CLIENT_NAME}}': escapeHtml(data.clientName || ''),
    '{{CLIENT_NATIONAL}}': escapeHtml(data.clientNational || ''),
    '{{CLIENT_COUNTRY}}': escapeHtml(data.clientCountry || ''),
    '{{CLIENT_PHONE}}': escapeHtml(data.clientPhone || ''),
    '{{ITEMS}}': buildItemsHtml(data),
    '{{TERMS}}': buildTermsHtml(data),
    '{{SUBTOTAL}}': escapeHtml(formatNumber(subtotal)),
    '{{TAX_RATE}}': escapeHtml(taxRate),
    '{{TAX_AMOUNT}}': escapeHtml(formatNumber(taxAmount)),
    '{{DISCOUNT}}': escapeHtml(formatNumber(discount)),
    '{{TOTAL}}': escapeHtml(formatNumber(total)),
    '{{CURRENCY}}': escapeHtml(data.currency || 'SAR'),
    '{{FOOTER_TEXT}}': escapeHtml(data.footerText || 'WaslTech'),
    '{{DOC_BADGE}}': type === 'invoice' ? 'Tax Invoice' : 'Commercial Quotation',
    '{{DOC_META_1_LABEL}}': type === 'invoice' ? 'Due Date' : 'Validity',
    '{{DOC_META_1_VALUE}}': type === 'invoice' ? (data.dueDate || 'N/A') : (data.validity || '30 Days'),
    '{{DOC_META_2_LABEL}}': type === 'invoice' ? 'Status' : 'Prepared For',
    '{{DOC_META_2_VALUE}}': type === 'invoice' ? 'Unpaid' : (data.clientName || 'Client'),
  };

  const logoBase64 = fs.existsSync(LOGO_FILE)
    ? `data:image/png;base64,${fs.readFileSync(LOGO_FILE).toString('base64')}`
    : '';

  let output = template.replace(/src="\/logo"/g, `src="${logoBase64}"`);
  for (const [needle, value] of Object.entries(replacements)) {
    output = output.replace(new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), value);
  }
  return output;
}

function getBrowserExecutablePath() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_PATH,
    process.env.CHROMIUM_PATH,
    process.env.BROWSER_PATH,
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/google-chrome'
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function launchBrowser() {
  const executablePath = getBrowserExecutablePath();
  const options = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  };
  if (executablePath) options.executablePath = executablePath;

  try {
    return await chromium.launch(options);
  } catch (firstError) {
    if (options.executablePath) {
      console.warn('Launch with explicit executablePath failed, retrying with bundled browser:', firstError.message);
      return chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
      });
    }
    throw firstError;
  }
}

app.get('/health', (_, res) => res.json({ ok: true }));

app.get('/logo', (req, res) => {
  if (!fs.existsSync(LOGO_FILE)) return res.status(404).send('Logo not found');
  res.sendFile(LOGO_FILE);
});

app.get('/login', (req, res) => {
  if (isAuthenticated(req)) return res.redirect('/app');
  res.sendFile(path.join(PUBLIC_DIR, 'login.html'));
});

app.post('/api/login', (req, res) => {
  const { username = '', password = '' } = req.body || {};
  if (username === AUTH_USER && password === AUTH_PASSWORD) {
    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { username, createdAt: Date.now() });
    res.setHeader('Set-Cookie', `${AUTH_COOKIE}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax`);
    return res.json({ ok: true, username });
  }
  return res.status(401).json({ error: 'Invalid credentials' });
});

app.post('/api/logout', (req, res) => {
  const token = getAuthToken(req);
  if (token) sessions.delete(token);
  res.setHeader('Set-Cookie', `${AUTH_COOKIE}=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax`);
  res.json({ ok: true });
});

app.get('/', (req, res) => {
  if (isAuthenticated(req)) return res.redirect('/app');
  return res.redirect('/login');
});

app.get('/app', requireAuth, (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/api/documents', requireAuth, (req, res) => {
  const docs = readDocs();
  res.json({ documents: docs });
});

app.post('/api/save-doc', requireAuth, (req, res) => {
  try {
    const data = req.body || {};
    const docs = readDocs();
    const doc = {
      id: Date.now(),
      savedAt: new Date().toISOString(),
      savedBy: sessions.get(getAuthToken(req))?.username || AUTH_USER,
      ...data,
    };
    docs.unshift(doc);
    writeDocs(docs.slice(0, 200));
    res.json({ ok: true, document: doc });
  } catch (error) {
    console.error('Save document error:', error);
    res.status(500).json({ error: 'Failed to save document', details: error.message });
  }
});

app.post('/api/generate', requireAuth, async (req, res) => {
  let browser;
  try {
    const html = buildHTML(req.body);
    browser = await launchBrowser();
    const page = await browser.newPage({ viewport: { width: 1280, height: 1800 } });
    await page.setContent(html, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    await page.emulateMedia({ media: 'print' });

    const pdfBuffer = await page.pdf({
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '10mm', right: '12mm', bottom: '14mm', left: '12mm' }
    });

    await page.close();
    await browser.close();

    const filename = `${(req.body?.docType || 'quotation')}-${req.body?.docNo || 'doc'}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  } catch (error) {
    if (browser) {
      try { await browser.close(); } catch (_) {}
    }
    console.error('PDF generation error:', error);
    res.status(500).json({
      error: 'Failed to generate PDF',
      details: error.message,
      hint: 'Install a Chromium browser or set PLAYWRIGHT_CHROMIUM_PATH if needed.'
    });
  }
});

app.post('/api/preview', requireAuth, (req, res) => {
  try {
    res.send(buildHTML(req.body));
  } catch (error) {
    console.error('Preview error:', error);
    res.status(500).json({ error: 'Failed to generate preview', details: error.message });
  }
});

app.use((req, res) => {
  if (req.headers.accept && req.headers.accept.includes('text/html')) {
    return res.redirect('/');
  }
  res.status(404).json({ error: 'Not found' });
});

app.listen(PORT, '0.0.0.0', () => {
  ensureDataStore();
  console.log(`WaslTech Document System running on http://localhost:${PORT}`);
  console.log(`Login user: ${AUTH_USER}`);
});
