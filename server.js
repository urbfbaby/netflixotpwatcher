const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ============================================================
// ENV Variables di Railway:
// ACCESS_PIN       = PIN 6 digit kamu
// WEBHOOK_SECRET   = string acak rahasia
// MAKE_API_KEY     = API key dari Make.com
// MAKE_SCENARIO_ID = ID scenario dari Make.com
// PORT             = (otomatis dari Railway)
// ============================================================

let latestOTP = null;

function extractOTP(text) {
  if (!text) return null;
  const patterns = [
    /your sign.?in code is[:\s]+(\d{4,8})/i,
    /kode masuk anda[:\s]+(\d{4,8})/i,
    /verification code[:\s]+(\d{4,8})/i,
    /one.?time code[:\s]+(\d{4,8})/i,
    /your code[:\s]+(\d{4,8})/i,
    /kode verifikasi[:\s]+(\d{4,8})/i,
    /code[:\s]+(\d{4,8})/i,
    /^\s*(\d{4,8})\s*$/m,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1];
  }
  return null;
}

// Zoho Flow / Make.com POST ke sini saat ada email Netflix
app.post('/api/webhook/zoho', (req, res) => {
  const secret = req.headers['x-webhook-secret'] || req.body.secret;
  if (!process.env.WEBHOOK_SECRET || secret !== process.env.WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { subject, body, from, date } = req.body;
  console.log('📧 Email masuk:', { subject, from });

  const otp = extractOTP(body) || extractOTP(subject);
  if (!otp) {
    console.log('⚠ OTP tidak ditemukan');
    return res.json({ received: true, otp_found: false });
  }

  latestOTP = {
    otp,
    subject: subject || '',
    from: from || '',
    receivedAt: date || new Date().toISOString(),
    storedAt: new Date().toISOString(),
  };

  console.log('✅ OTP tersimpan:', otp);
  res.json({ received: true, otp_found: true, otp });
});

// Trigger Make.com scenario secara manual
app.post('/api/trigger-fetch', async (req, res) => {
  const pin = req.headers['x-access-pin'];
  if (!pin || pin !== process.env.ACCESS_PIN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const apiKey = process.env.MAKE_API_KEY;
  const scenarioId = process.env.MAKE_SCENARIO_ID;

  if (!apiKey || !scenarioId) {
    return res.status(500).json({ error: 'Make.com API belum dikonfigurasi' });
  }

  try {
    const response = await fetch(
      `https://eu1.make.com/api/v2/scenarios/${scenarioId}/run`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Token ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }
    );

    const data = await response.json();
    console.log('Make.com trigger response:', data);

    if (response.ok) {
      res.json({ success: true, message: 'Scenario triggered' });
    } else {
      res.status(500).json({ error: 'Gagal trigger Make.com', detail: data });
    }
  } catch (err) {
    console.error('Trigger error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Verifikasi PIN
app.post('/api/verify-pin', (req, res) => {
  const { pin } = req.body;
  if (!pin) return res.status(400).json({ error: 'PIN required' });
  if (pin === process.env.ACCESS_PIN) {
    res.json({ success: true });
  } else {
    res.status(401).json({ error: 'PIN salah' });
  }
});

// Ambil OTP
app.get('/api/otp', (req, res) => {
  const pin = req.headers['x-access-pin'];
  if (!pin || pin !== process.env.ACCESS_PIN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!latestOTP) {
    return res.json({ found: false, message: 'Belum ada OTP Netflix' });
  }
  const ageMinutes = Math.floor((Date.now() - new Date(latestOTP.storedAt)) / 60000);
  const isExpired = ageMinutes > 10;
  res.json({ found: true, otp: latestOTP.otp, subject: latestOTP.subject, receivedAt: latestOTP.receivedAt, ageMinutes, isExpired });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', hasOTP: !!latestOTP, lastOTPAt: latestOTP?.storedAt || null });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
