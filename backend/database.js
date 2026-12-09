// database.js
const Database = require('better-sqlite3');
const path = require('path');

// Ngecek apakah ada environment variable DB_PATH (buat Railway)
// Kalau nggak ada, pakai folder lokal (buat di laptop)
const dbPath = process.env.DB_PATH || path.join(__dirname, 'nexora.db');

// Bikin/buka file database
const db = new Database(dbPath);

// Bikin tabel kalau belum ada
db.exec(`
  CREATE TABLE IF NOT EXISTS chat_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// Fungsi nyimpen 1 pesan (bisa dari user atau AI)
function saveMessage(sessionId, role, content) {
    const stmt = db.prepare(`
        INSERT INTO chat_history (session_id, role, content) 
        VALUES (?, ?, ?)
    `);
    stmt.run(sessionId, role, content);
}

// Fungsi ngambil semua history berdasarkan Session ID
function getHistory(sessionId) {
    const stmt = db.prepare(`
        SELECT role, content FROM chat_history 
        WHERE session_id = ? 
        ORDER BY id ASC
    `);
    return stmt.all(sessionId);
}

// Fungsi hapus history (buat tombol "New Chat")
function clearHistory(sessionId) {
    const stmt = db.prepare(`DELETE FROM chat_history WHERE session_id = ?`);
    stmt.run(sessionId);
}

module.exports = { saveMessage, getHistory, clearHistory };