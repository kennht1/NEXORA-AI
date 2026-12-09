const CONFIG = {
  // GANTI JADI INI: Biar nembak ke backend Express lo
  apiEndpoint: "/api/chat" 
};

const root = document.documentElement;
const themeToggleBtn = document.getElementById("themeToggleBtn");
const newChatBtn = document.getElementById("newChatBtn");
const scrollArea = document.getElementById("scrollArea");
const emptyState = document.getElementById("emptyState");
const thread = document.getElementById("thread");
const promptInput = document.getElementById("promptInput");
const sendBtn = document.getElementById("sendBtn");
const statusText = document.getElementById("statusText");

// UBAH: Tambahin System Prompt di awal biar AI tau identitasnya
const SYSTEM_PROMPT = { 
  role: "system", 
  content: "Kamu adalah NEXORA, asisten AI yang ramah, pintar, dan menjawab dengan bahasa Indonesia yang santai." 
};

let messages = [SYSTEM_PROMPT]; // UBAH: Inisialisasi pakai System Prompt
let isGenerating = false;
let abortController = null;

function applyTheme(theme) {
  root.setAttribute("data-theme", theme);
  themeToggleBtn.textContent = theme === "dark" ? "Mode Terang" : "Mode Gelap";
  try {
    localStorage.setItem("chat-theme", theme);
  } catch (_) {}
}

(function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem("chat-theme");
  } catch (_) {}
  const initial = saved === "dark" || saved === "light" ? saved : "light";
  applyTheme(initial);
})();

themeToggleBtn.addEventListener("click", () => {
  const current = root.getAttribute("data-theme");
  applyTheme(current === "dark" ? "light" : "dark");
});

function scrollToBottom() {
  scrollArea.scrollTop = scrollArea.scrollHeight;
}

function autoResize() {
  promptInput.style.height = "auto";
  promptInput.style.height = Math.min(promptInput.scrollHeight, 180) + "px";
  updateSendButtonState();
}

function updateSendButtonState() {
  if (isGenerating) {
    sendBtn.disabled = false;
    sendBtn.textContent = "Hentikan";
    sendBtn.className = "send-btn generating";
    return;
  }

  const hasText = promptInput.value.trim().length > 0;
  sendBtn.disabled = !hasText;
  sendBtn.textContent = "Kirim";
  sendBtn.className = hasText ? "send-btn active" : "send-btn";
}

async function copyToClipboard(text, btn, defaultLabel) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    btn.textContent = "Tersalin";
    clearTimeout(btn._timer);
    btn._timer = setTimeout(() => {
      btn.textContent = defaultLabel;
    }, 1500);
  } catch (_) {
    btn.textContent = "Gagal";
  }
}

function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInline(text) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
        return `<code class="inline-code">${escapeHtml(part.slice(1, -1))}</code>`;
      }
      return escapeHtml(part).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    })
    .join("");
}

function renderMarkdown(rawText) {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inCode = false;
  let codeLang = "";
  let codeBuf = [];
  let listType = null;

  function closeList() {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  }

  function flushCode() {
    const lang = escapeHtml(codeLang || "text");
    const code = escapeHtml(codeBuf.join("\n"));
    out.push(
      `<div class="code-block">` +
        `<div class="code-header">` +
          `<span class="code-lang">${lang}</span>` +
          `<button type="button" class="copy-code-btn">Salin</button>` +
        `</div>` +
        `<pre><code>${code}</code></pre>` +
      `</div>`
    );
    codeBuf = [];
    codeLang = "";
  }

  for (const line of lines) {
    if (line.trimStart().startsWith("```")) {
      if (!inCode) {
        closeList();
        inCode = true;
        codeLang = line.trim().slice(3).trim();
        codeBuf = [];
      } else {
        inCode = false;
        flushCode();
      }
      continue;
    }

    if (inCode) {
      codeBuf.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      closeList();
      const tag = `h${heading[1].length + 1}`;
      out.push(`<${tag} class="md-heading">${formatInline(heading[2])}</${tag}>`);
      continue;
    }

    const ul = trimmed.match(/^[-*]\s+(.+)$/);
    if (ul) {
      if (listType !== "ul") {
        closeList();
        listType = "ul";
        out.push(`<ul class="md-list">`);
      }
      out.push(`<li>${formatInline(ul[1])}</li>`);
      continue;
    }

    const ol = trimmed.match(/^\d+\.\s+(.+)$/);
    if (ol) {
      if (listType !== "ol") {
        closeList();
        listType = "ol";
        out.push(`<ol class="md-list">`);
      }
      out.push(`<li>${formatInline(ol[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p class="md-paragraph">${formatInline(line)}</p>`);
  }

  closeList();
  if (inCode) flushCode();
  return out.join("");
}

function appendUserMessage(text) {
  const entry = document.createElement("article");
  entry.className = "entry";

  const role = document.createElement("div");
  role.className = "entry-role";
  role.textContent = "Anda";

  const content = document.createElement("div");
  content.className = "user-content";
  content.textContent = text;

  entry.appendChild(role);
  entry.appendChild(content);
  thread.appendChild(entry);
  scrollToBottom();
}

function appendAssistantPlaceholder() {
  const entry = document.createElement("article");
  entry.className = "entry assistant-entry";

  const role = document.createElement("div");
  role.className = "entry-role";
  role.textContent = "Asisten";

  const content = document.createElement("div");
  content.className = "assistant-content";

  const loading = document.createElement("span");
  loading.className = "loading-status";
  loading.textContent = "Menyusun respons...";
  content.appendChild(loading);

  const actions = document.createElement("div");
  actions.className = "entry-actions";
  actions.hidden = true;

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "copy-msg-btn";
  copyBtn.textContent = "Salin respons";
  copyBtn.addEventListener("click", () => {
    copyToClipboard(entry.dataset.rawText || "", copyBtn, "Salin respons");
  });

  actions.appendChild(copyBtn);
  entry.appendChild(role);
  entry.appendChild(content);
  entry.appendChild(actions);
  thread.appendChild(entry);
  scrollToBottom();

  return { entry, content, actions };
}

function buildDemoReply(promptText) {
  if (promptText.toLowerCase().includes("debounce")) {
    return (
      `Fungsi \`debounce\` menunda eksekusi hingga tidak ada pemanggilan baru selama jeda waktu tertentu:\n\n` +
      "```typescript\n" +
      "export function debounce<T extends (...args: unknown[]) => void>(\n" +
      "  fn: T,\n" +
      "  delayMs = 300\n" +
      ") {\n" +
      "  let timer: ReturnType<typeof setTimeout> | undefined;\n\n" +
      "  return (...args: Parameters<T>) => {\n" +
      "    if (timer) clearTimeout(timer);\n" +
      "    timer = setTimeout(() => fn(...args), delayMs);\n" +
      "  };\n" +
      "}\n" +
      "```\n\n" +
      `Cocok dipakai untuk input pencarian agar tidak memanggil API pada setiap ketikan.`
    );
  }

  return (
    `Berikut respons contoh untuk: **${promptText}**\n\n` +
    `1. Tata letak menggunakan alur dokumen rata kiri selebar maksimal \`740px\`.\n` +
    `2. Pemisah input dan blok kode memakai garis border tipis \`1px\`.\n` +
    `3. Anda dapat menghubungkan API sendiri melalui \`CONFIG.apiEndpoint\`.\n\n` +
    "```json\n" +
    "{\n" +
    '  "method": "POST",\n' +
    '  "headers": { "Content-Type": "application/json" },\n' +
    '  "body": { "messages": [] }\n' +
    "}\n" +
    "```"
  );
}

async function requestReply(history, onUpdate, signal) {
  if (!CONFIG.apiEndpoint) {
    const full = buildDemoReply(history[history.length - 1].content);
    const tokens = full.split(/(\s+)/);
    let acc = "";

    for (const token of tokens) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");
      acc += token;
      onUpdate(acc);
      await new Promise((r) => setTimeout(r, 18));
    }
    return acc;
  }

  const res = await fetch(CONFIG.apiEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: history }),
    signal
  });

  if (!res.ok) {
    throw new Error(`Permintaan gagal dengan status ${res.status}`);
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const data = await res.json();
    // UBAH: Tambahin data.balasan sesuai response backend lo
    const text = data.balasan || data.reply || data.message || data.content || "";
    onUpdate(text);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let fullText = "";
  let sseBuffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value, { stream: true });
    if (contentType.includes("text/event-stream")) {
      sseBuffer += chunk;
      const lines = sseBuffer.split("\n");
      sseBuffer = lines.pop() || "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const parsed = JSON.parse(payload);
          const delta =
            parsed.choices?.[0]?.delta?.content ??
            parsed.delta ??
            parsed.token ??
            parsed.content ??
            "";
          fullText += delta;
        } catch {
          fullText += payload;
        }
      }
    } else {
      fullText += chunk;
    }
    onUpdate(fullText);
  }

  return fullText;
}

async function handleSend(presetText) {
  if (isGenerating) return;
  const text = (presetText ?? promptInput.value).trim();
  if (!text) return;

  emptyState.hidden = true;
  thread.hidden = false;

  if (!presetText) {
    promptInput.value = "";
    autoResize();
  }

  messages.push({ role: "user", content: text });
  appendUserMessage(text);

  // UBAH: Batasi history biar nggak kena limit token API (max 10 percakapan)
  if (messages.length > 21) {
    messages = [messages[0], ...messages.slice(-20)];
  }

  const { entry, content, actions } = appendAssistantPlaceholder();
  let latestText = "";

  isGenerating = true;
  abortController = new AbortController();
  statusText.textContent = "Menghasilkan respons...";
  updateSendButtonState();

  try {
    latestText = await requestReply(
      messages,
      (partial) => {
        latestText = partial;
        entry.dataset.rawText = partial;
        content.innerHTML = renderMarkdown(partial);
        scrollToBottom();
      },
      abortController.signal
    );

    if (!latestText) {
      entry.dataset.rawText = "";
      content.innerHTML = `<p class="md-paragraph">Tidak ada respons dari server.</p>`;
    } else {
      messages.push({ role: "assistant", content: latestText });
      actions.hidden = false;
    }
  } catch (err) {
    if (err.name === "AbortError") {
      if (latestText) {
        messages.push({ role: "assistant", content: latestText });
        actions.hidden = false;
      } else {
        content.innerHTML = `<p class="md-paragraph">Generasi dihentikan.</p>`;
      }
    } else {
      content.innerHTML = `<p class="md-paragraph">Terjadi kesalahan: ${escapeHtml(err.message)}</p>`;
    }
  } finally {
    isGenerating = false;
    abortController = null;
    statusText.textContent = "Siap";
    updateSendButtonState();
    promptInput.focus();
  }
}

thread.addEventListener("click", (e) => {
  const btn = e.target.closest(".copy-code-btn");
  if (!btn) return;
  const codeEl = btn.closest(".code-block")?.querySelector("code");
  if (codeEl) {
    copyToClipboard(codeEl.textContent || "", btn, "Salin");
  }
});

promptInput.addEventListener("input", autoResize);

promptInput.addEventListener("keydown", (e) => {
  if (e.isComposing) return;
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (!isGenerating) handleSend();
  }
});

sendBtn.addEventListener("click", () => {
  if (isGenerating && abortController) {
    abortController.abort();
  } else {
    handleSend();
  }
});

document.querySelectorAll(".prompt-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    handleSend(btn.dataset.prompt);
  });
});

newChatBtn.addEventListener("click", () => {
  if (abortController) abortController.abort();
  // UBAH: Reset balik ke System Prompt, jangan array kosong
  messages = [SYSTEM_PROMPT]; 
  thread.innerHTML = "";
  thread.hidden = true;
  emptyState.hidden = false;
  promptInput.value = "";
  autoResize();
  promptInput.focus();
});