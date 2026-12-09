require('dotenv').config();

async function getChatId() {
    const token = process.env.TELEGRAM_BOT_TOKEN;

    if (!token) {
        console.log("Bot token belum ditemukan!");
        return;
    }

    const response = await fetch(
        `https://api.telegram.org/bot${token}/getUpdates`
    );

    const data = await response.json();
    const message = data.result?.at(-1)?.message;

    if (!message) {
        console.log("Kirim /start ke bot, lalu jalankan ulang.");
        return;
    }

    console.log("Chat ID:", message.chat.id);
}

getChatId();