// telegramBot.js
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const AUTHORIZED_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const API_URL = `https://api.telegram.org/bot${BOT_TOKEN}`;

let lastUpdateId = 0;

async function sendMessage(chatId, text) {
    try {
        await fetch(`${API_URL}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: chatId, text: text, parse_mode: 'HTML' })
        });
    } catch (err) {
        console.error('[BOT] Gagal kirim pesan:', err.message);
    }
}

async function pollUpdates() {
    try {
        // Nanya ke Telegram: Ada pesan baru nggak?
        const res = await fetch(`${API_URL}/getUpdates?offset=${lastUpdateId + 1}&timeout=30`);
        const data = await res.json();

        if (data.ok && data.result.length > 0) {
            for (const update of data.result) {
                lastUpdateId = update.update_id;
                const message = update.message;

                // Abaikan kalau bukan pesan teks
                if (!message || !message.text) continue;

                const chatId = message.chat.id.toString();
                const text = message.text.trim().toLowerCase();

                // 🔒 KEAMANAN: Cek apakah yang chat adalah lo (admin)
                if (chatId !== AUTHORIZED_CHAT_ID.toString()) {
                    console.log(`[BOT] Akses ditolak dari Chat ID: ${chatId}`);
                    await sendMessage(chatId, '⛔ Maaf, kamu tidak punya akses ke bot ini.');
                    continue;
                }

                // --- LOGIKA PERINTAH ---
                if (text === '/ping') {
                    await sendMessage(chatId, '🏓 <b>Pong!</b> Bot aktif dan siap menerima perintah.');
                
                } else if (text === '/status') {
                    const uptime = process.uptime();
                    const hours = Math.floor(uptime / 3600);
                    const minutes = Math.floor((uptime % 3600) / 60);
                    const mem = process.memoryUsage().heapUsed / 1024 / 1024;

                    await sendMessage(chatId, 
                        `📊 <b>NEXORA SERVER STATUS</b>\n\n` +
                        `🟢 Status: ONLINE\n` +
                        `⏱️ Uptime: ${hours} Jam ${minutes} Menit\n` +
                        `💾 RAM Terpakai: ${mem.toFixed(2)} MB\n` +
                        `🛡️ Security: ACTIVE`
                    );
                
                } else if (text === '/help') {
                    await sendMessage(chatId, 
                        `🤖 <b>NEXORA BOT COMMANDS</b>\n\n` +
                        `/ping - Cek koneksi bot\n` +
                        `/status - Cek kondisi server\n` +
                        `/help - Tampilkan menu ini`
                    );
                
                } else {
                    await sendMessage(chatId, '❓ Perintah tidak dikenal. Ketik /help untuk melihat menu.');
                }
            }
        }
    } catch (error) {
        console.error('[BOT ERROR] Gagal polling:', error.message);
    } finally {
        // Ulangi pengecekan tiap 3 detik
        setTimeout(pollUpdates, 3000); 
    }
}

function startBot() {
    if (!BOT_TOKEN) {
        console.error('[BOT] Tidak bisa jalan, TELEGRAM_BOT_TOKEN kosong.');
        return;
    }
    console.log('[BOT] Telegram Two-Way Bot berhasil dijalankan!');
    pollUpdates();
}

module.exports = { startBot };