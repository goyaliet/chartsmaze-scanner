const puppeteer = require('puppeteer');
const nodemailer = require('nodemailer');

(async () => {
  const date = new Date().toISOString().split('T')[0];
  let browser = null;

  try {
    console.log('Launching browser...');
    browser = await puppeteer.launch({
      headless: 'new',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1400, height: 900 });

    console.log('Navigating to ChartsMaze...');
    await page.goto('https://chartsmaze.com/custom-scanner', { waitUntil: 'networkidle2', timeout: 60000 });

    // Dismiss any popups
    try {
      await page.waitForSelector('button[class*="close"], button[aria-label*="close"], .modal button', { timeout: 5000 });
      const closeBtn = await page.$('button[class*="close"], button[aria-label*="close"], .modal button');
      if (closeBtn) await closeBtn.click();
    } catch (_) {}

    // Wait for table data
    console.log('Waiting for table data...');
    await page.waitForSelector('table tbody tr', { timeout: 45000 });
    await new Promise(r => setTimeout(r, 3000));

    // Extract headers
    const headers = await page.evaluate(() =>
      Array.from(document.querySelectorAll('table thead th'))
        .map(th => th.innerText.trim().replace(/\n/g, ' '))
    );

    // Extract all rows
    const rows = await page.evaluate(() =>
      Array.from(document.querySelectorAll('table tbody tr')).map(row =>
        Array.from(row.querySelectorAll('td')).map(td => td.innerText.trim().replace(/\n/g, ' '))
      )
    );

    console.log('Extracted ' + rows.length + ' rows');
    await browser.close();
    browser = null;

    // Build CSV
    const csvLines = [headers.join(',')];
    rows.forEach(row => {
      csvLines.push(row.map(cell => '"' + cell.replace(/"/g, '""') + '"').join(','));
    });
    const csvContent = csvLines.join('\n');

    // Build HTML table
    const tableRows = rows.map(row =>
      '<tr>' + row.map(cell => '<td style="padding:6px 10px;border:1px solid #ddd;">' + cell + '</td>').join('') + '</tr>'
    ).join('');

    const htmlBody = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head>' +
      '<body style="font-family:Arial,sans-serif;font-size:13px;color:#222;max-width:1200px;margin:auto">' +
      '<h2 style="color:#1a73e8;">ChartsMaze Custom Scanner — ' + date + '</h2>' +
      '<p>Found <strong>' + rows.length + ' stocks</strong> matching your criteria.</p>' +
      '<table style="border-collapse:collapse;width:100%;font-size:12px;">' +
      '<thead><tr>' + headers.map(h => '<th style="padding:8px 10px;background:#1a73e8;color:#fff;border:1px solid #1558b0;text-align:left;">' + h + '</th>').join('') + '</tr></thead>' +
      '<tbody>' + tableRows + '</tbody></table>' +
      '<p style="color:#888;font-size:11px;margin-top:20px;">Automated report by ChartsMaze Bot</p>' +
      '</body></html>';

    // Send email
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    });

    await transporter.sendMail({
      from: '"ChartsMaze Bot" <' + process.env.GMAIL_USER + '>',
      to: process.env.RECIPIENT_EMAIL || 'goyal.iet@gmail.com',
      subject: 'ChartsMaze Scan - ' + date + ' | ' + rows.length + ' stocks',
      html: htmlBody,
      attachments: [{ filename: 'chartsmaze_scan_' + date + '.csv', content: csvContent, contentType: 'text/csv' }],
    });

    console.log('Done! ' + rows.length + ' stocks emailed.');
    process.exit(0);

  } catch (err) {
    if (browser) await browser.close().catch(() => {});
    console.error('Error:', err.message);
    process.exit(1);
  }
})();
