const chatToggle = true;

(() => {
    if (!chatToggle) return;

    const playerName = new URLSearchParams(location.search).get('username12')?.trim().slice(0, 40) || 'Player';
    const apiBase = location.protocol === 'file:' ? 'http://127.0.0.1:8765' : location.origin;
    const apiUrl = `${apiBase}/api/chat`;
    const playerIdKey = 'myscript2_player_id';
    const playerId = sessionStorage.getItem(playerIdKey)
        || (crypto.randomUUID ? crypto.randomUUID() : `player_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    sessionStorage.setItem(playerIdKey, playerId);
    const seenMessages = new Set();
    let lastSequence = 0;
    let initialPollComplete = false;
    let pollInFlight = false;

    const root = document.createElement('aside');
    root.id = 'myscript2-chat';
    root.innerHTML = `
        <button class="chat-toggle" type="button" aria-expanded="false">Chat (T)</button>
        <section class="chat-panel" aria-label="Game chat" hidden>
            <header><strong>Chat</strong><span class="chat-status" role="status">Connecting…</span></header>
            <div class="chat-messages" role="log" aria-live="polite"></div>
            <form class="chat-form">
                <input class="chat-input" maxlength="240" autocomplete="off" aria-label="Chat message" placeholder="Press Enter to chat">
                <button type="submit">Send</button>
            </form>
        </section>`;

    const style = document.createElement('style');
    style.textContent = `
        #myscript2-chat { position:fixed; right:16px; bottom:16px; z-index:2147483000; color:#f8fafc; font:14px/1.4 system-ui,sans-serif; }
        #myscript2-chat * { box-sizing:border-box; }
        #myscript2-chat button { padding:7px 11px; border:1px solid #475569; border-radius:6px; color:inherit; background:#0f172a; font:inherit; cursor:pointer; }
        #myscript2-chat button:hover { background:#1e293b; }
        #myscript2-chat .chat-toggle { float:right; box-shadow:0 4px 18px #0006; }
        #myscript2-chat .chat-panel { clear:both; display:flex; flex-direction:column; gap:8px; width:min(360px,calc(100vw - 32px)); height:min(360px,calc(100vh - 100px)); margin-bottom:9px; padding:10px; border:1px solid #475569; border-radius:9px; background:rgba(15,23,42,.96); box-shadow:0 12px 32px #0009; }
        #myscript2-chat .chat-panel[hidden] { display:none; }
        #myscript2-chat header { display:flex; justify-content:space-between; align-items:center; }
        #myscript2-chat .chat-status { color:#94a3b8; font-size:11px; }
        #myscript2-chat .chat-messages { display:flex; flex:1; flex-direction:column; gap:5px; overflow:auto; overflow-wrap:anywhere; padding:6px; border-radius:5px; background:#020617; }
        #myscript2-chat .chat-message { color:#e2e8f0; }
        #myscript2-chat .chat-message.chat-death { color:#fca5a5; font-weight:700; }
        #myscript2-chat .chat-form { display:flex; gap:6px; }
        #myscript2-chat .chat-input { flex:1; min-width:0; padding:8px; border:1px solid #475569; border-radius:6px; color:#f8fafc; background:#1e293b; font:inherit; }
    `;
    document.head.appendChild(style);
    document.body.appendChild(root);

    const toggle = root.querySelector('.chat-toggle');
    const panel = root.querySelector('.chat-panel');
    const status = root.querySelector('.chat-status');
    const messages = root.querySelector('.chat-messages');
    const form = root.querySelector('.chat-form');
    const input = root.querySelector('.chat-input');

    function setOpen(open, focusInput = false) {
        panel.hidden = !open;
        toggle.setAttribute('aria-expanded', String(open));
        if (open) {
            toggle.removeAttribute('aria-label');
            messages.scrollTop = messages.scrollHeight;
            if (focusInput) input.focus();
        }
    }

    function appendMessage(message, notify = false) {
        const key = message.sequence ?? message.id;
        if (key !== undefined && seenMessages.has(key)) return;
        if (key !== undefined) seenMessages.add(key);

        const item = document.createElement('div');
        item.className = `chat-message${message.kind === 'death' ? ' chat-death' : ''}`;
        item.textContent = message.kind === 'death'
            ? message.text
            : `${message.name}: ${message.text}`;
        messages.appendChild(item);
        while (messages.childElementCount > 100) messages.firstElementChild.remove();
        if (panel.hidden) toggle.setAttribute('aria-label', 'New chat message');
        messages.scrollTop = messages.scrollHeight;
        if (notify && message.kind === 'death') setOpen(true);
    }

    async function request(url, options = {}) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 2500);
        try {
            return await fetch(url, { ...options, signal: controller.signal, cache: 'no-store' });
        } finally {
            clearTimeout(timeout);
        }
    }

    async function pollMessages() {
        if (pollInFlight) return;
        pollInFlight = true;
        try {
            const response = await request(`${apiUrl}?game=3d-world&after=${lastSequence}`);
            if (!response.ok) throw new Error(`Chat server returned ${response.status}.`);
            const data = await response.json();
            status.textContent = 'Connected';
            for (const message of data.messages || []) {
                appendMessage(message, initialPollComplete);
                if (Number.isSafeInteger(message.sequence)) lastSequence = Math.max(lastSequence, message.sequence);
            }
            initialPollComplete = true;
        } catch {
            status.textContent = 'Offline · messages stay in this tab';
        } finally {
            pollInFlight = false;
        }
    }

    async function sendMessage(text, kind = 'chat') {
        const cleanText = String(text).trim().slice(0, 240);
        if (!cleanText) return false;
        const payload = { id: playerId, name: playerName, game: '3d-world', text: cleanText, kind };
        try {
            const response = await request(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
                body: JSON.stringify(payload)
            });
            if (!response.ok) throw new Error(`Chat server returned ${response.status}.`);
            const data = await response.json();
            appendMessage(data.message, kind === 'death');
            if (Number.isSafeInteger(data.message?.sequence)) {
                lastSequence = Math.max(lastSequence, data.message.sequence);
            }
            status.textContent = 'Connected';
        } catch {
            appendMessage({ id: `local-${Date.now()}-${Math.random()}`, name: playerName, text: cleanText, kind }, kind === 'death');
            status.textContent = 'Offline · messages stay in this tab';
            try {
                channel?.postMessage({ name: playerName, text: cleanText, kind });
            } catch {
                return true;
            }
        }
        return true;
    }

    let channel = null;
    if ('BroadcastChannel' in window) {
        channel = new BroadcastChannel('myscript2-game-chat');
        channel.addEventListener('message', event => {
            if (event.data?.name && event.data?.text) {
                appendMessage({ ...event.data, id: `broadcast-${Date.now()}-${Math.random()}` }, true);
            }
        });
    }

    toggle.addEventListener('click', () => setOpen(panel.hidden, true));
    form.addEventListener('submit', event => {
        event.preventDefault();
        const text = input.value;
        input.value = '';
        sendMessage(text);
        input.focus();
    });
    window.addEventListener('keydown', event => {
        if (event.key.toLowerCase() !== 't' || event.ctrlKey || event.altKey || event.metaKey) return;
        const target = event.target;
        if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
        event.preventDefault();
        setOpen(panel.hidden, true);
    });

    window.MyScript2Chat = {
        send: sendMessage,
        reportDeath(message) {
            return sendMessage(message, 'death');
        },
        open() {
            setOpen(true, true);
        }
    };

    pollMessages();
    window.setInterval(pollMessages, 1500);
})();
