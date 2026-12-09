const Database = require('better-sqlite3');
const path = require('path');

const dbPath = process.env.DB_PATH || path.join(__dirname, 'nexora.db');
const db = new Database(dbPath);

db.exec(`
  CREATE TABLE IF NOT EXISTS chat_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

function saveMessage(sessionId, role, content) {
    const stmt = db.prepare(`INSERT INTO chat_history (session_id, role, content) VALUES (?, ?, ?)`);
    stmt.run(sessionId, role, content);
}

function getHistory(sessionId) {
    const stmt = db.prepare(`SELECT role, content FROM chat_history WHERE session_id = ? ORDER BY id ASC`);
    return stmt.all(sessionId);
}

function clearHistory(sessionId) {
    const stmt = db.prepare(`DELETE FROM chat_history WHERE session_id = ?`);
    stmt.run(sessionId);
}

// Fungsi baru buat ngambil daftar judul chat
function getSessions() {
    const stmt = db.prepare(`
        SELECT session_id, content as title, created_at 
        FROM chat_history 
        WHERE role = 'user' AND id IN (
            SELECT MIN(id) FROM chat_history WHERE role = 'user' GROUP BY session_id
        )
        ORDER BY id DESC LIMIT 30
    `);
    return stmt.all();
}

module.exports = { saveMessage, getHistory, clearHistory, getSessions };