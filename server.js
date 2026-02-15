const express = require('express');
const cors = require('cors');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ============================================================
// CONFIG — isi di file .env
// ACCESS_PIN=pin_keluarga (contoh: 1234)
// WEBHOOK_SECRET=rahasia_webhook (contoh: abc123xyz)
// PORT=3001
// ============================================================

// Simpan OTP di memory
let latestOTP = null;

// Ekstrak OTP dari teks email Netflix
function extractOTP(text) {
  if (!text) return null;
  const patterns = [
    /your sign.?in code is[:\s]+(\d{4,6})/i,
    /kode masuk anda[:\s]+(\d{4,6})/i,
    /verification code[:\s]+(\d{4,6})/i,
    /one.?time code[:\s]+(\d{4,6})/i,
    /your code[:\s]+(\d{4,6})/i,
    /kode verifikasi[:\s]+(\d{4,6})/i,
    /code[:\s]+(\d{4,6})/i,
    /^\s*(\d{4,6})\s*$/m,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1];
  }
  return null;
}

// Zoho Flow POST ke sini setiap ada email Netflix masuk
app.post('/api/webhook/zoho', (req, res) => {
  const secret = req.headers['x-webhook-secret'] || req.body.secret;
  if (!process.env.WEBHOOK_SECRET || secret !== process.env.WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { subject, body, from, date } = req.body;
  console.log('📧 Email masuk dari Zoho Flow:', { subject, from });

  const otp = extractOTP(body) || extractOTP(subject);
  if (!otp) {
    console.log('⚠ OTP tidak ditemukan di email ini');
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

// Ambil OTP (require PIN di header)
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
