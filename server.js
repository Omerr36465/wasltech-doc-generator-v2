const express = require('express');
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 18924;

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Serve logo
app.get('/logo', (req, res) => {
    const logoPath = path.join(__dirname, 'wasltech-logo-new.png');
    if (fs.existsSync(logoPath)) {
        res.sendFile(logoPath);
    } else {
        res.status(404).send('Logo not found');
    }
});

// Pre-load logo as base64 for PDF embedding
let logoBase64 = '';
const logoPath = path.join(__dirname, 'wasltech-logo-new.png');
if (fs.existsSync(logoPath)) {
    const logoBuffer = fs.readFileSync(logoPath);
    logoBase64 = `data:image/png;base64,${logoBuffer.toString('base64')}`;
    console.log('Logo loaded as base64 (' + Math.round(logoBase64.length / 1024) + ' KB)');
} else {
    console.warn('WARNING: Logo file not found at', logoPath);
}

function buildHTML(data) {
    const type = data.docType || 'quotation';
    const template = type === 'invoice' ? 'invoice-template.html' : 'quotation-template.html';
    const templatePath = path.join(__dirname, 'public', template);
    let html = fs.readFileSync(templatePath, 'utf8');

    // Replace logo src with base64 data URI for PDF rendering
    html = html.replace(/src="\/logo"/g, `src="${logoBase64}"`);

    html = html.replace(/\{\{DOC_TITLE\}\}/g, type === 'invoice' ? 'INVOICE' : 'QUOTATION');
    html = html.replace(/\{\{DOC_NO\}\}/g, data.docNo || '');
    html = html.replace(/\{\{DOC_DATE\}\}/g, data.docDate || '');
    html = html.replace(/\{\{VALIDITY\}\}/g, data.validity || '30 Days');
    html = html.replace(/\{\{DUE_DATE\}\}/g, data.dueDate || '');

    html = html.replace(/\{\{COMPANY_NAME\}\}/g, data.companyName || '');
    html = html.replace(/\{\{COMPANY_ADDRESS\}\}/g, data.companyAddress || '');
    html = html.replace(/\{\{COMPANY_CITY\}\}/g, data.companyCity || '');
    html = html.replace(/\{\{COMPANY_NATIONAL\}\}/g, data.companyNational || '');
    html = html.replace(/\{\{COMPANY_PHONE\}\}/g, data.companyPhone || '');
    html = html.replace(/\{\{COMPANY_EMAIL\}\}/g, data.companyEmail || '');
    html = html.replace(/\{\{COMPANY_WEB\}\}/g, data.companyWeb || '');

    html = html.replace(/\{\{CLIENT_NAME\}\}/g, data.clientName || '');
    html = html.replace(/\{\{CLIENT_NATIONAL\}\}/g, data.clientNational || '');
    html = html.replace(/\{\{CLIENT_COUNTRY\}\}/g, data.clientCountry || '');
    html = html.replace(/\{\{CLIENT_PHONE\}\}/g, data.clientPhone || '');

    let itemsHtml = '';
    if (data.items && data.items.length > 0) {
        data.items.forEach((item, index) => {
            const num = String(index + 1).padStart(2, '0');
            if (type === 'invoice') {
                itemsHtml += `<tr>
                    <td class="col-num">${num}</td>
                    <td class="col-desc">${item.description || ''}</td>
                    <td class="col-qty">${item.qty || 1}</td>
                    <td class="col-price">${formatNumber(item.price || 0)}</td>
                    <td class="col-total">${formatNumber((item.qty || 1) * (item.price || 0))}</td>
                </tr>`;
            } else {
                itemsHtml += `<tr>
                    <td class="col-num">${num}</td>
                    <td class="col-desc">${item.description || ''}</td>
                </tr>`;
            }
        });
    }
    html = html.replace('{{ITEMS}}', itemsHtml);

    let termsHtml = '';
    if (data.terms && data.terms.length > 0) {
        data.terms.forEach(term => {
            termsHtml += `<li>${term}</li>`;
        });
    }
    html = html.replace('{{TERMS}}', termsHtml);

    html = html.replace(/\{\{SUBTOTAL\}\}/g, formatNumber(data.subtotal || 0));
    html = html.replace(/\{\{TAX_RATE\}\}/g, data.taxRate || '15');
    html = html.replace(/\{\{TAX_AMOUNT\}\}/g, formatNumber(data.taxAmount || 0));
    html = html.replace(/\{\{DISCOUNT\}\}/g, formatNumber(data.discount || 0));
    html = html.replace(/\{\{TOTAL\}\}/g, formatNumber(data.total || 0));
    html = html.replace(/\{\{CURRENCY\}\}/g, data.currency || 'SAR');
    html = html.replace(/\{\{DOC_TYPE_UPPER\}\}/g, type === 'invoice' ? 'INVOICE' : 'QUOTATION');
    html = html.replace(/\{\{FOOTER_TEXT\}\}/g, data.footerText || 'WaslTech Establishment');

    return html;
}

// API to generate PDF
app.post('/api/generate', async (req, res) => {
    try {
        const data = req.body;
        const html = buildHTML(data);

        const browser = await chromium.launch({ headless: true });
        const page = await browser.newPage();
        await page.setContent(html, { waitUntil: 'networkidle' });
        const pdfBuffer = await page.pdf({
            format: 'A4',
            margin: { top: '8mm', right: '15mm', bottom: '15mm', left: '15mm' },
            printBackground: true
        });
        await browser.close();

        const filename = `${data.docType || 'quotation'}-${data.docNo || 'doc'}.pdf`;
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send(pdfBuffer);
    } catch (error) {
        console.error('PDF generation error:', error);
        res.status(500).json({ error: 'Failed to generate PDF', details: error.message });
    }
});

// API to preview HTML
app.post('/api/preview', async (req, res) => {
    try {
        const html = buildHTML(req.body);
        res.send(html);
    } catch (error) {
        console.error('Preview error:', error);
        res.status(500).json({ error: 'Failed to generate preview', details: error.message });
    }
});

function formatNumber(num) {
    return Number(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

app.listen(PORT, '0.0.0.0', () => {
    console.log(`WaslTech Document System running on http://localhost:${PORT}`);
});
