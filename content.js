// content.js
// === Reddit TL;DR — content script (modal popup + button near kebab) ===

// --- Config: point this to your Flask API base ---
const API_BASE =
    localStorage.getItem("tldr_api_base") || "http://127.0.0.1:5057";

// Match Reddit threads and normalized shortlinks
const THREAD_RE =
    /https?:\/\/(?:www\.|old\.|np\.|new\.|amp\.)?reddit\.com\/.+\/comments\/[^/?#]+/i;
const SHORT_RE = /https?:\/\/(?:www\.)?redd\.it\/[^/?#]+/i;

function currentThreadUrl() {
    const href = location.href;
    if (THREAD_RE.test(href) || SHORT_RE.test(href)) return href.split("#")[0];
    return null;
}

// Wait for a selector under a given root (polling for a short time)
function waitForSelector(selector, { root = document, timeoutMs = 3000, stepMs = 100 } = {}) {
    return new Promise((resolve) => {
        const t0 = performance.now();
        const tick = () => {
            const el = root.querySelector(selector);
            if (el) return resolve(el);
            if (performance.now() - t0 >= timeoutMs) return resolve(null);
            setTimeout(tick, stepMs);
        };
        tick();
    });
}


/* =========================  PLACE BUTTON BY THE KEBAB  ========================= */

function getTitleRow() {
    const h1 = document.querySelector("h1");
    if (!h1) return null;
    return (
        h1.closest('div[data-test-id="post-content"]') ||
        h1.closest('article[data-test-id="post-content"]') ||
        h1.closest("article") ||
        h1.closest("div")
    );
}

function findKebabInRow(row) {
    if (!row) return null;
    const candidates = [
        'button[aria-label="More options"]',
        'button[aria-label*="More"]',
        'button[aria-label*="options"]',
        'button[aria-haspopup="menu"]',
        'button[aria-label*="overflow"]',
        'button[title*="More"]',
    ];
    for (const sel of candidates) {
        const el = row.querySelector(sel);
        if (el) return el;
    }
    return Array.from(row.querySelectorAll("button")).find((b) =>
        /more|option|overflow|menu/i.test(
            (b.getAttribute("aria-label") || b.title || "").toLowerCase()
        )
    );
}

function findTimestampInRow(row) {
    if (!row) return null;
    const el = row.querySelector(
        'a[data-click-id="timestamp"], time, span[data-testid="post_timestamp"], a[href*="/comments/"]'
    );
    return el || null;
}

async function ensureTLDRButtonByKebab() {
    const row = getTitleRow();
    if (!row) return;

    let btn = document.getElementById("rtl-open-btn");
    if (!btn) {
        btn = document.createElement("button");
        btn.id = "rtl-open-btn";
        btn.className = "rtl-mini-btn rtl-mini-btn--kebab";
        btn.type = "button";
        btn.textContent = "TL;DR";
        btn.title = "Summarize this thread";
        btn.addEventListener("click", () => openModalAndRun());
        btn.style.visibility = "hidden";
    }

    let kebab = findKebabInRow(row);
    if (kebab) {
        kebab.insertAdjacentElement("beforebegin", btn);
        btn.style.visibility = "";
        return;
    }

    const ts = findTimestampInRow(row);
    if (ts && btn.previousElementSibling !== ts) {
        ts.insertAdjacentElement("afterend", btn);
        btn.style.visibility = "";
    } else if (!btn.parentElement) {
        row.appendChild(btn);
    }

    kebab = await waitForSelector(
        'button[aria-label="More options"], button[aria-label*="More"], button[aria-label*="options"], button[aria-haspopup="menu"], button[aria-label*="overflow"], button[title*="More"]',
        { root: row, timeoutMs: 2500, stepMs: 100 }
    );
    if (kebab) {
        kebab.insertAdjacentElement("beforebegin", btn);
        btn.style.visibility = "";
        return;
    }

    const once = new MutationObserver(() => {
        const kb = findKebabInRow(row);
        if (kb) {
            kb.insertAdjacentElement("beforebegin", btn);
            btn.style.visibility = "";
            once.disconnect();
        }
    });
    once.observe(row, { childList: true, subtree: true });
}


/* =========================  THEME (light/dark)  ========================= */

const THEME_KEY = "rtl_theme"; // "light" | "dark"

function getStoredTheme(cb) {
    if (chrome?.storage?.sync?.get) {
        chrome.storage.sync.get([THEME_KEY], (res) => {
            const v = res?.[THEME_KEY];
            cb(v === "dark" || v === "light" ? v : "light");
        });
    } else {
        try {
            const v = localStorage.getItem(THEME_KEY);
            cb(v === "dark" || v === "light" ? v : "light");
        } catch {
            cb("light");
        }
    }
}

function setStoredTheme(mode) {
    if (chrome?.storage?.sync?.set) {
        chrome.storage.sync.set({ [THEME_KEY]: mode });
    } else {
        try { localStorage.setItem(THEME_KEY, mode); } catch { }
    }
}

function applyTheme(rootEl, mode) {
    rootEl.classList.remove("rtl-dark", "rtl-light");
    rootEl.classList.add(mode === "dark" ? "rtl-dark" : "rtl-light");
}

function syncThemeButton(btn, mode) {
    const isDark = mode === "dark";
    const moon = btn?.querySelector('[data-ic="moon"]');
    const sun = btn?.querySelector('[data-ic="sun"]');

    if (moon) moon.style.display = isDark ? "none" : "inline-block";
    if (sun) sun.style.display = isDark ? "inline-block" : "none";

    btn.classList.toggle("rtl-theme-btn--dark", isDark);
    btn.classList.toggle("rtl-theme-btn--light", !isDark);
}

/* =========================  MODAL WIDGET SHELL  ========================= */

function ensureModalShell() {
    if (document.getElementById("rtl-overlay")) return;

    const wrap = document.createElement("div");
    wrap.id = "rtl-overlay";
    wrap.setAttribute("aria-hidden", "true");
    wrap.innerHTML = `
  <div class="rtl-backdrop" data-rtl-close></div>
  <div class="rtl-modal" role="dialog" aria-modal="true" aria-labelledby="rtl-modal-title">
    <div class="rtl-card">
      <div class="rtl-header">
        <div class="rtl-logo">R</div>
        <div class="rtl-title">
          <div class="rtl-h1" id="rtl-modal-title">Reddit TL;DR</div>
          <div class="rtl-sub">Summaries of Reddit comments</div>
        </div>
        <!-- THEME BUTTON NEXT TO TITLE -->
        <button id="rtl-theme" class="rtl-btn rtl-theme-btn" title="Toggle theme" aria-label="Toggle theme">
          <svg data-ic="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor">
            <path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" stroke-width="1.5"/>
          </svg>
          <svg data-ic="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" style="display:none">
            <circle cx="12" cy="12" r="4" stroke-width="1.5"/>
            <path d="M12 2v2m0 16v2m10-10h-2M4 12H2m15.07 7.07l-1.41-1.41M8.34 8.34L6.93 6.93m10.14 0l-1.41 1.41M8.34 15.66l-1.41 1.41" stroke-width="1.5"/>
          </svg>
          <span>Theme</span>
        </button>
        <!-- MODE DROPDOWN ON THE RIGHT -->
        <select id="rtl-mode" class="rtl-select" title="Choose view">
          <option value="tldr">TL;DR</option>
          <option value="pos">🙂 Positive</option>
          <option value="neg">🙁 Negative</option>
        </select>
        <button class="rtl-close" id="rtl-close" aria-label="Close">×</button>
      </div>

      <div class="rtl-progress" id="rtl-progress" hidden>
        <div class="rtl-progress-bar" id="rtl-progress-bar"></div>
        <span id="rtl-eta" class="rtl-eta"></span>
      </div>

      <div id="rtl-error" class="rtl-error" hidden></div>

      <div id="rtl-post" class="rtl-post" hidden>
        <div id="rtl-post-title" class="rtl-post-title"></div>
        <div id="rtl-post-sub" class="rtl-post-sub"></div>
      </div>

      <div id="rtl-content" class="rtl-content">Loading…</div>

      <div class="rtl-footer">
        <span>Powered by <strong>OpenAI</strong></span>
        <button id="rtl-retry" class="rtl-btn" title="Re-run on this page">↻ Refresh</button>
      </div>
    </div>
  </div>`;

    document.body.appendChild(wrap);

    // Theme init + toggle with icon sync
    const themeBtn = wrap.querySelector("#rtl-theme");
    getStoredTheme((mode) => {
        applyTheme(wrap, mode);
        if (themeBtn) syncThemeButton(themeBtn, mode);
    });
    themeBtn?.addEventListener("click", () => {
        const isDark = wrap.classList.contains("rtl-dark");
        const next = isDark ? "light" : "dark";
        applyTheme(wrap, next);
        setStoredTheme(next);
        syncThemeButton(themeBtn, next);
    });

    // close handlers: backdrop, ×, Esc
    wrap.addEventListener("click", (e) => {
        if (e.target?.hasAttribute?.("data-rtl-close")) closeModal();
    });
    document.getElementById("rtl-close")?.addEventListener("click", closeModal);
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && isModalOpen()) closeModal();
    });
}

function isModalOpen() {
    return document.getElementById("rtl-overlay")?.classList.contains("open");
}
function openModal() {
    ensureModalShell();
    const o = document.getElementById("rtl-overlay");
    if (!o) return;
    o.classList.add("open");
    o.setAttribute("aria-hidden", "false");
    document.body.classList.add("rtl-no-scroll");
}
function closeModal() {
    const o = document.getElementById("rtl-overlay");
    if (!o) return;
    o.classList.remove("open");
    o.setAttribute("aria-hidden", "true");
    document.body.classList.remove("rtl-no-scroll");
}

/* =========================  RENDER + API  ========================= */

function setModeDropdownValue(val) {
    const sel = document.getElementById("rtl-mode");
    if (!sel) return;
    const allowed = ["tldr", "pos", "neg"];
    sel.value = allowed.includes(val) ? val : "tldr";
}

function wireEvents(state) {
    const sel = document.getElementById("rtl-mode");
    const retry = document.getElementById("rtl-retry");

    if (sel) {
        sel.addEventListener("change", () => {
            const v = sel.value;
            chrome.storage?.sync?.set?.({ rtl_last_mode: v });
            renderContent(state, v);
        });
    }
    if (retry) {
        retry.addEventListener("click", () => openModalAndRun(true));
    }
}

function showProgress(active) {
    const box = document.getElementById("rtl-progress");
    const bar = document.getElementById("rtl-progress-bar");
    const eta = document.getElementById("rtl-eta");
    if (!box || !bar || !eta) return;

    if (!active) {
        box.hidden = true;
        bar.style.width = "0%";
        eta.textContent = "";
        return;
    }

    box.hidden = false;
    let start = performance.now();
    let target = 11000 + Math.random() * 4000;
    function tick(now) {
        const elapsed = now - start;
        const ratio = Math.min(0.97, 1 - Math.exp(-2.5 * (elapsed / target)));
        bar.style.width = (ratio * 100).toFixed(1) + "%";
        const remain = Math.max(1, Math.ceil((target - elapsed) / 1000));
        eta.textContent = `~${remain}s`;
        if (!box.hidden) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
}

function renderError(msg) {
    const e = document.getElementById("rtl-error");
    const c = document.getElementById("rtl-content");
    showProgress(false);
    if (e && c) {
        e.textContent = msg || "Something went wrong";
        e.hidden = false;
        c.textContent = "";
    }
}

function renderMeta(data) {
    const t = document.getElementById("rtl-post-title");
    const s = document.getElementById("rtl-post-sub");
    const box = document.getElementById("rtl-post");
    if (!t || !s || !box) return;
    t.textContent = data.title || "";
    s.textContent = data.subreddit ? `r/${data.subreddit}` : "";
    box.hidden = !(data.title || data.subreddit);
}

function renderContent(state, mode) {
    const el = document.getElementById("rtl-content");
    if (!el) return;
    const { summary, pos_summary, neg_summary } = state;
    let text = "";
    switch (mode) {
        case "pos": text = pos_summary || "No positive details."; break;
        case "neg": text = neg_summary || "No negative details."; break;
        default: text = summary || "No TL;DR available."; break;
    }
    el.textContent = text;
}

async function fetchSummary(url) {
    const resp = await fetch(`${API_BASE}/api/summarize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, sort: "top" }),
    });
    if (!resp.ok) {
        let detail = "";
        try {
            const j = await resp.json();
            detail = j.error ? ` – ${j.error}` : "";
        } catch { }
        throw new Error(`API ${resp.status}${detail}`);
    }
    return resp.json();
}

async function openModalAndRun() {
    const url = currentThreadUrl();
    if (!url) return;
    ensureModalShell();
    openModal();

    chrome.storage?.sync?.get?.(["rtl_last_mode"], (res) =>
        setModeDropdownValue(res?.rtl_last_mode || "tldr")
    );

    const state = {};
    try {
        showProgress(true);
        const data = await fetchSummary(url);
        Object.assign(state, data);
        renderMeta(state);

        const sel = document.getElementById("rtl-mode");
        const mode = sel ? sel.value : "tldr";
        renderContent(state, mode);
        showProgress(false);
    } catch (e) {
        showProgress(false);
        renderError(e.message);
    }

    wireEvents(state);
}

/* =========================  SPA NAV + BOOT  ========================= */

const obs = new MutationObserver(() => {
    if (currentThreadUrl()) {
        ensureTLDRButtonByKebab();
    }
});
obs.observe(document.documentElement, { subtree: true, childList: true });

if (currentThreadUrl()) ensureTLDRButtonByKebab();
