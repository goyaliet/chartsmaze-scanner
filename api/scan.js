const chromium = require('@sparticuz/chromium');
const puppeteer = require('puppeteer-core');
const nodemailer = require('nodemailer');

module.exports = async (req, res) => {
  let browser = null;

  try {
    browser = await puppeteer.launch({
      args: chromium.args,
      defaultViewport: chromium.defaultViewport,
      executablePath: await chromium.executablePath(),
      headless: chromium.headless,
    });

    const page = await browser.newPage();
    await page.setUserAgent(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
    );

    await page.goto('https://chartsmaze.com/custom-scanner', {
      waitUntil: 'networkidle2',
      timeout: 30000,
    });

    await new Promise(r => setTimeout(r, 2000));
    try {
      const buttons = await page.$$('button');
      for (const btn of buttons) {
        const text = await btn.evaluate(el => el.textContent.trim());
        if (text === 'Close' || text === 'Maybe Later') {
          await btn.click();
          await new Promise(r => setTimeout(r, 500));
          break;
        }
      }
    } catch (_) {}

    await page.waitForSelector('table tbody tr', { timeout: 20000 });
    await new Promise(r => setTimeout(r, 1500));

    const { rows } = await page.evaluate(() => {
      const rows = [];
      document.querySelectorAll('table tbody tr').forEach(tr => {
        const cells = Array.from(tr.querySelectorAll('td')).map(td => {
          return td.innerText
            .replace(/[\u2605\u{1F511}\u{1F363}\u{1F4A1}]/gu, '')
            .replace(/\s*(B|S)\s*$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        });
        if (cells.length > 0 && cells[0]) rows.push(cells);
      });
      return { rows };
    });

    await browser.close();
    browser = null;

    if (!rows.length) throw new Error('No stock data found in table');

    const today = new Date();
    const date = today.toISOString().split('T')[0];

    const CSV_HEADER =
      'Stock Name,RS Rating,Basic Industry,Market Cap(Cr.),1 Day Returns(%),' +
      '1 Month Returns(%),3 Month Returns(%),Stock Price(Rs),Sector,' +
      'Industry 1W Rank,Industry 1M Rank,Industry 3M Rank';

    const csvLines = rows.map(r =>
      r.map(cell => '"' + cell.replace(/"/g, '""') + '"').join(',')
    );
    const csvContent = [CSV_HEADER, ...csvLines].join('\n');

    const tableRows = rows.map((r, i) => {
      const bg = i % 2 === 0 ? '#f9f9f9' : '#ffffff';
      const color = (v) => parseFloat(v) >= 0 ? '#1a7a5e' : '#c0392b';
      return '<tr style="background:' + bg + '"><td><strong>' + r[0] + '</strong></td><td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3] + '</td><td style="color:' + color(r[4]) + '">' + r[4] + '</td><td style="color:' + color(r[5]) + '">' + r[5] + '</td><td style="color:' + color(r[6]) + '">' + r[6] + '</td><td>' + r[7] + '</td><td>' + (r[8]||'') + '</td></tr>';
    }).join('');

    const htmlBody = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="font-family:Arial,sans-serif;font-size:13px;color:#222;max-width:900px;margin:auto"><h2 style="color:#1a7a5e">ChartsMaze Scan - ' + date + '</h2><p>Hi Pradeep,</p><p>ChartsMaze Custom Scanner report for <strong>' + date + '</strong>. Total stocks: <strong>' + rows.length + '</strong>. CSV attached.</p><table border="1" cellpadding="5" cellspacing="0" style="border-collapse:collapse;font-size:12px;width:100%"><thead><tr style="background:#1a7a5e;color:white;text-align:left"><th>Stock</th><th>RS</th><th>Industry</th><th>Mkt Cap</th><th>1D%</th><th>1M%</th><th>3M%</th><th>Price(Rs)</th><th>Sector</th></tr></thead><tbody>' + tableRows + '</tbody></table><p style="margin-top:16px;color:#888;font-size:11px">Generated automatically - ChartsMaze Custom Scanner - Vercel Cron</p></body></html>';

    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD,
      },
    });

    await transporter.sendMail({
      from: '"ChartsMaze Bot" <' + process.env.GMAIL_USER + '>',
      to: process.env.RECIPIENT_EMAIL || 'goyal.iet@gmail.com',
      subject: 'ChartsMaze Scan - ' + date + ' | ' + rows.length + ' stocks',
      html: htmlBody,
      attachments: [{ filename: 'chartsmaze_scan_' + date + '.csv', content: csvContent, contentType: 'text/csv' }],
    });

    console.log('Scan complete: ' + rows.length + ' stocks sent');
    res.status(200).json({ success: true, date, stocks: rows.length });

  } catch (err) {
    if (browser) { try { await browser.close(); } catch (_) {} }
    console.error('Scan failed:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};
