const express = require('express');
const axios = require('axios');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

// Import Modul
const { notify } = require('./telegramNotifier.js');
const { startBot } = require('./telegramBot.js');
const db = require('./database.js'); // <--- IMPORT DATABASE

const app = express();
const PORT = process.env.PORT || 5000;

app.set('trust proxy', 1);
app.use(cors());
app.use(express.json());
app.use(helmet({ contentSecurityPolicy: false }));

const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Terlalu banyak request ke API. Silakan tunggu 1 menit.' }
});

// ================================
// SECURITY & MEMORY CLEANUP
// ================================
const visitorCooldown = new Map(), apiRequestTimes = new Map(), trafficAlertCooldown = new Map();
const VISITOR_COOLDOWN = 10 * 60 * 1000, REQUEST_WINDOW = 60 * 1000, REQUEST_THRESHOLD = 15, ALERT_COOLDOWN = 60 * 1000;
const VISITOR_TTL = 60 * 60 * 1000, ALERT_TTL = 60 * 60 * 1000;

setInterval(() => {
    const now = Date.now();
    for (const [ip, lastVisit] of visitorCooldown.entries()) { if (now - lastVisit > VISITOR_TTL) visitorCooldown.delete(ip); }
    for (const [ip, requests] of apiRequestTimes.entries()) { const active = requests.filter(t => now - t < REQUEST_WINDOW); if (active.length === 0) apiRequestTimes.delete(ip); else apiRequestTimes.set(ip, active); }
    for (const [ip, lastAlert] of trafficAlertCooldown.entries()) { if (now - lastAlert > ALERT_TTL) trafficAlertCooldown.delete(ip); }
}, 15 * 60 * 1000).unref();

function getClientIP(req) { return (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, ''); }
function isLoopbackIP(ip) { return ip === '127.0.0.1' || ip === '::1'; }

app.use((req, res, next) => {
    const ip = getClientIP(req), now = Date.now();
    if (ip === 'unknown' || isLoopbackIP(ip)) return next();

    const lastVisit = visitorCooldown.get(ip) || 0;
    if (now - lastVisit > VISITOR_COOLDOWN) {
        visitorCooldown.set(ip, now);
        notify({ level: 'INFO', service: 'Security', message: '📡 NEW DEVICE CONNECTED', key: `device:${ip}`, meta: { ip, method: req.method, path: req.path } }).catch(() => {});
    }
    if (req.path.startsWith('/api/')) {
        let requests = (apiRequestTimes.get(ip) || []).filter(t => now - t < REQUEST_WINDOW);
        requests.push(now); apiRequestTimes.set(ip, requests);
        const lastAlert = trafficAlertCooldown.get(ip) || 0;
        if (requests.length >= REQUEST_THRESHOLD && now - lastAlert > ALERT_COOLDOWN) {
            trafficAlertCooldown.set(ip, now);
            notify({ level: 'WARNING', service: 'Security', message: '⚠️ HIGH API REQUEST VOLUME', key: `traffic:${ip}`, meta: { ip, requests: `${requests.length}/60s` } }).catch(() => {});
        }
    }
    next();
});

// ================================
// ROUTES
// ================================
app.use(express.static(path.join(__dirname, '../frontend')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, '../frontend/index.html')));

app.use('/api/', apiLimiter);

// API HISTORY & SAVE
app.post('/api/chat/history', (req, res) => {
    const { sessionId } = req.body;
    if (!sessionId) return res.json({ history: [] });
    try { res.json({ history: db.getHistory(sessionId) }); } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/chat/save', (req, res) => {
    const { sessionId, role, content } = req.body;
    if (!sessionId || !role || !content) return res.status(400).end();
    try { db.saveMessage(sessionId, role, content); res.json({ success: true }); } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/chat/clear', (req, res) => {
    const { sessionId } = req.body;
    if (!sessionId) return res.status(400).end();
    try { db.clearHistory(sessionId); res.json({ success: true }); } catch (e) { res.status(500).json({ error: e.message }); }
});

// API CHAT STREAMING
app.post('/api/chat', async (req, res) => {
    const messages = req.body.messages;
    const sessionId = req.body.sessionId;

    if (!Array.isArray(messages) || messages.length === 0) return res.status(400).json({ error: 'Format pesan salah.' });

    // Simpen pesan user ke DB
    if (sessionId) {
        const lastUserMsg = messages.filter(m => m.role === 'user').pop();
        if (lastUserMsg) db.saveMessage(sessionId, 'user', lastUserMsg.content);
    }

    try {
        const response = await axios.post(
            'https://openrouter.ai/api/v1/chat/completions',
            { model: process.env.AI_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b:free', messages, stream: true },
            { headers: { 'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`, 'Content-Type': 'application/json', 'HTTP-Referer': `http://localhost:${PORT}`, 'X-Title': 'NEXORA AI' }, responseType: 'stream', timeout: 30000 }
        );

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        response.data.pipe(res);
        req.on('close', () => response.data.destroy());

    } catch (error) {
        console.error('=== ERROR OPENROUTER ===', error.message);
        notify({ level: 'CRITICAL', service: 'AI Chat', message: '❌ OpenRouter Error', key: 'openrouter:error', meta: { error: error.message } }).catch(() => {});
        if (!res.headersSent) res.status(500).json({ error: 'Waduh, AI-nya lagi error nih.' }); else res.end();
    }
});

app.get('/api/status', (req, res) => {
    res.json({ name: 'NEXORA', status: 'ONLINE', database: 'SQLITE', telegram: 'ENABLED', timestamp: new Date().toISOString() });
});

app.use((err, req, res, next) => {
    console.error('Unhandled Error:', err.stack);
    notify({ level: 'CRITICAL', service: 'NEXORA Server', message: `💥 Unhandled Error: ${err.message}`, key: `express:err:${req.path}`, meta: { path: req.path } }).catch(() => {});
    res.status(500).json({ error: 'Internal Server Error' });
});

// ================================
// START SERVER
// ================================
const requiredEnvs = ['OPENROUTER_API_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID'];
const missingEnvs = requiredEnvs.filter(env => !process.env[env]);

if (missingEnvs.length > 0) {
    console.error('\n❌ [FATAL ERROR] Env belum diset:', missingEnvs.join(', '), '\n');
    process.exit(1);
}

app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n================================\n       NEXORA AI ASSISTANT\n================================\nSERVER  : http://localhost:${PORT}\nDATABASE: SQLITE (nexora.db)\n================================\n`);
    startBot();
});