/**
 * JrTimer App Logic — v2.1.0
 * Security hardened (XSS prevention), performance optimized (100k+ solves via IndexedDB),
 * and all known bugs fixed.
 */
 
console.log(
    "%c JrTimer %c\\n\\nThis project is open-source under the AGPLv3 License.\\nIf you modify this software and provide access to it over a network,\\nyou MUST offer the complete source code of your modified version under the AGPLv3 license.\\n\\nOriginal Project: https://jrtimer.jrcompany.uk/",
    "color: white; background: #137fec; font-size: 24px; padding: 4px 12px; border-radius: 8px; font-weight: bold;",
    "color: inherit; font-size: 14px;"
);

async function initApp() {
    const timerDisplay       = document.getElementById('timer-display');
    const timerContainer     = document.getElementById('timer-container');
    const decimalDisplay     = document.getElementById('timer-decimals');
    const scrambleDisplay    = document.getElementById('scramble-display');
    const scrambleLengthDisplay = document.getElementById('scramble-length');
    const sessionCountDisplay = document.getElementById('session-count');
    const solvesList         = document.getElementById('solves-list');
    const eventSelect        = document.getElementById('event-select');
    const mobileEventSelect  = document.getElementById('mobile-event-select');

    // Stats Elements (Desktop)
    const statsAo5         = document.getElementById('stats-ao5');
    const statsAo12        = document.getElementById('stats-ao12');
    const statsBest        = document.getElementById('stats-best');
    const statsMainAo100   = document.getElementById('stats-main-ao100');
    const sessionMeanDisplay  = document.getElementById('session-mean');
    const sessionBestDisplay  = document.getElementById('session-best');
    const statsSessionBest = document.getElementById('stats-session-best');
    const statsBestAo5     = document.getElementById('stats-best-ao5');
    const statsBestAo12    = document.getElementById('stats-best-ao12');
    const statsBestAo100   = document.getElementById('stats-best-ao100');

    // Mobile Stats Elements
    const mobileAo5   = document.getElementById('mobile-ao5');
    const mobileAo12  = document.getElementById('mobile-ao12');
    const mobileBest  = document.getElementById('mobile-best');
    const mobileAo100 = document.getElementById('mobile-ao100');

    if (!timerDisplay) return;

    // ─── Security: HTML escape — self-contained so XSS protection never fails even if JrDB not loaded ─
    function escapeHtml(str) {
        if (typeof str !== 'string') return String(str);
        return str
            .replace(/&/g,  '&amp;')
            .replace(/</g,  '&lt;')
            .replace(/>/g,  '&gt;')
            .replace(/"/g,  '&quot;')
            .replace(/'/g,  '&#39;')
            .replace(/\//g, '&#x2F;');
    }
    // safeMin: avoid Math.min(...largeArray) call stack overflow
    const safeMin = window.JrDB?.safeMin ?? ((arr) => { let m=arr[0]; for(let i=1;i<arr.length;i++) if(arr[i]<m) m=arr[i]; return m; });
    window.escapeHtml = escapeHtml;

    // ─── Settings ─────────────────────────────────────────────────────────────
    let settings = {};
    try {
        settings = JSON.parse(localStorage.getItem('jrtimer_settings') || '{}');
    } catch { settings = {}; }
    settings = {
        theme:            'light',
        bgTheme:          'sakura',
        holdDelay:        300,
        language:         'en',
        inspection:       true,
        wcaVoice:         true,
        resultVoice:      true,
        stackmatEnabled:  false,
        ...settings
    };
    // ─── One-time migration: force-enable inspection/voice for existing users ──
    // Old defaults had inspection/wcaVoice/resultVoice as false. This runs once
    // per device to correct that, then marks settingsVersion so it won't repeat.
    if (!settings.settingsVersion) {
        settings.inspection   = true;
        settings.wcaVoice     = true;
        settings.resultVoice  = true;
        settings.settingsVersion = 1;
        try { localStorage.setItem('jrtimer_settings', JSON.stringify(settings)); } catch {}
    }

    applyTheme(settings.theme);

    // ─── i18n ─────────────────────────────────────────────────────────────────
    function getI18n(key) {
        const lang = settings.language || 'en';
        return (window.translations && window.translations[lang] && window.translations[lang][key])
            || (window.translations && window.translations['en'] && window.translations['en'][key])
            || key;
    }
    window.getI18n = getI18n;

    function updateUILanguage() {
        if (window.applyLanguage) {
            window.applyLanguage(settings.language || 'en');
        }
    }

    function setLanguage(lang) {
        settings.language = lang;
        if (window.setLanguage) {
            window.setLanguage(lang);
        } else {
            localStorage.setItem('jrtimer_settings', JSON.stringify(settings));
            if (window.applyLanguage) window.applyLanguage(lang);
        }
        if (typeof renderSolvesList === 'function') renderSolvesList();
        if (typeof newScramble === 'function') newScramble();
    }

    updateUILanguage();

    window.addEventListener('settingsUpdated', () => {
        try { settings = { ...settings, ...JSON.parse(localStorage.getItem('jrtimer_settings') || '{}') }; } catch {}
        if (timer) timer.hideRunning = !!settings.hideRunning;
        updateManualInputState();
        applyScrambleSize();
        if (window.applyLanguage) window.applyLanguage(settings.language || 'en');
        if (typeof renderSolvesList === 'function') renderSolvesList();
    });

    function applyTheme(theme) {
        if (theme === 'dark')       document.documentElement.classList.add('dark');
        else if (theme === 'light') document.documentElement.classList.remove('dark');
        else {
            if (window.matchMedia('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark');
            else document.documentElement.classList.remove('dark');
        }
    }

    // ─── Init DB & load recent solves ─────────────────────────────────────────
    if (window.JrDB) await window.JrDB.init();

    // In-memory cache: only the most recent 200 solves.
    // This is enough for Ao5 / Ao12 / Ao100 and the sidebar (shows 50).
    // Full history lives in IndexedDB.
    let solves = window.JrDB ? await window.JrDB.getRecentSolves(200) : [];
    window.jrtimer_solves_live = solves;

    // ─── Timer ────────────────────────────────────────────────────────────────
    const timer = new window.JrTimer(timerDisplay, decimalDisplay);
    if (settings.hideRunning) timer.hideRunning = true;

    // ─── Puzzle Visualizer & Event Setup ─────────────────────────────────────
    const EVENT_PAGE_MAP = {
        '333': '/',
        '222': '/2x2',
        '444': '/4x4',
        '555': '/5x5',
        '666': '/6x6',
        '777': '/7x7',
        'pyram': '/pyraminx',
        'minx': '/megaminx',
        'skewb': '/skewb',
        'sq1': '/square1',
        'clock': '/clock',
        '333oh': '/333oh',
        '333bf': '/333bld',
        '444bf': '/444bld',
        '555bf': '/555bld',
        '333fm': '/333fmc'
    };

    let currentEvent = (eventSelect && eventSelect.value) ? eventSelect.value : (new URLSearchParams(window.location.search).get('event') || '333');
    let stackmatDecoder = null;
    let lastStackmatStatus = null;
    const puzzleViz  = window.PuzzleVisualizer ? new window.PuzzleVisualizer('cube-visualization') : null;
    let   puzzleState = null;
    if      (currentEvent === '222' && window.Cube2State)   puzzleState = new window.Cube2State();
    else if (['333','333oh','333bf','333fm','333mbf'].includes(currentEvent) && window.CubeState) puzzleState = new window.CubeState();
    else if (['444','444bf'].includes(currentEvent) && window.CubeNxNState) puzzleState = new window.CubeNxNState(4);
    else if (['555','555bf'].includes(currentEvent) && window.CubeNxNState) puzzleState = new window.CubeNxNState(5);
    else if (currentEvent === '666' && window.CubeNxNState) puzzleState = new window.CubeNxNState(6);
    else if (currentEvent === '777' && window.CubeNxNState) puzzleState = new window.CubeNxNState(7);
    const cubeContainer = document.getElementById('cube-visualization');

    // ─── Scramble size ────────────────────────────────────────────────────────
    function applyScrambleSize() {
        const el = document.getElementById('scramble-display');
        if (el && settings.scrambleSize) el.style.fontSize = settings.scrambleSize + '%';
    }
    applyScrambleSize();

    // ─── Voice Preload ─────────────────────────────────────────────────────────
    // On many mobile browsers, speechSynthesis.getVoices() returns [] until the
    // async 'voiceschanged' event fires.  We eagerly cache the list so the
    // speak() function always has voices available.
    let cachedVoices = [];
    if ('speechSynthesis' in window) {
        cachedVoices = window.speechSynthesis.getVoices();
        window.speechSynthesis.onvoiceschanged = () => {
            cachedVoices = window.speechSynthesis.getVoices();
        };
    }

    // ─── Audio Engine (iOS / Android / iPad compatible) ───────────────────────
    // iOS Safari suspends AudioContext by default and CAN re-suspend it after
    // periods of inactivity.  We therefore:
    //   1. Create the AudioContext lazily.
    //   2. Resume it on EVERY user-gesture (touch / key), not just the first.
    //   3. Play a silent buffer on the very first gesture to "unlock" playback.
    //   4. Pre-schedule inspection beeps on the AudioContext clock so they fire
    //      from hardware, independent of JS timers.
    let audioCtx = null;
    let audioFirstUnlocked = false;
    let scheduledBeeps = [];

    function getAudioCtx() {
        if (!audioCtx) {
            try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
        }
        return audioCtx;
    }

    // Called on EVERY user-gesture (touchstart, keydown).
    // Ensures AudioContext is 'running' even if iOS re-suspended it.
    function ensureAudioResumed() {
        const ctx = getAudioCtx();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
        // One-time unlock: play silent buffer + init speechSynthesis
        if (!audioFirstUnlocked) {
            try {
                const buf = ctx.createBuffer(1, 1, 22050);
                const src = ctx.createBufferSource();
                src.buffer = buf;
                src.connect(ctx.destination);
                src.start(0);
            } catch (e) {}
            if ('speechSynthesis' in window) {
                try {
                    const u = new SpeechSynthesisUtterance('ready');
                    u.volume = 0.0001;
                    if (!window.activeSpeechUtterances) window.activeSpeechUtterances = [];
                    window.activeSpeechUtterances.push(u);
                    u.onend = u.onerror = () => {
                        window.activeSpeechUtterances = window.activeSpeechUtterances.filter(item => item !== u);
                    };
                    window.speechSynthesis.speak(u);
                } catch (e) {}
            }
            audioFirstUnlocked = true;
        }
    }

    // Schedule a beep at a specific AudioContext timestamp.
    function scheduleBeepAt(when, freq, duration, volume) {
        const ctx = getAudioCtx();
        if (!ctx) return null;
        try {
            if (ctx.state === 'suspended') ctx.resume().catch(() => {});
            const osc  = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, when);
            gain.gain.setValueAtTime(volume, when);
            gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
            osc.start(when);
            osc.stop(when + duration + 0.05);
            return osc;
        } catch (e) { return null; }
    }

    // Play a beep immediately.
    function playBeep(freq, duration, volume) {
        const ctx = getAudioCtx();
        if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        scheduleBeepAt(ctx.currentTime + 0.02, freq, duration, volume);
    }

    // Play a celebratory PB fanfare arpeggio (C5 -> E5 -> G5 -> C6).
    function playPBFanfareSound() {
        const ctx = getAudioCtx();
        if (!ctx) return;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const now = ctx.currentTime + 0.05;
        const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
        notes.forEach((freq, idx) => {
            scheduleBeepAt(now + (idx * 0.09), freq, 0.18, 0.5);
        });
    }

    // Toast notification manager
    function showToast(message, isPB = false) {
        let toast = document.getElementById('jrtimer-toast-el');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'jrtimer-toast-el';
            toast.className = 'jrtimer-toast';
            document.body.appendChild(toast);
        }
        toast.innerHTML = isPB
            ? `<span class="material-symbols-outlined text-amber-400">emoji_events</span> <span>${escapeHtml(message)}</span>`
            : `<span class="material-symbols-outlined text-primary">info</span> <span>${escapeHtml(message)}</span>`;
        
        if (isPB) toast.classList.add('pb-toast');
        else toast.classList.remove('pb-toast');

        toast.classList.add('show');
        setTimeout(() => {
            toast.classList.remove('show');
        }, 3200);
    }
    window.showJrToast = showToast;

    // Cancel pre-scheduled inspection beeps (user started timer early).
    function cancelScheduledBeeps() {
        scheduledBeeps.forEach(osc => { if (osc) try { osc.stop(); } catch (e) {} });
        scheduledBeeps = [];
    }

    // Unlock audio on the VERY FIRST touch/click anywhere on the page.
    // Register active (non-passive) listeners to allow SpeechSynthesis/AudioContext to unlock on iOS Safari.
    document.addEventListener('touchstart', ensureAudioResumed, { passive: false });
    document.addEventListener('touchend',   ensureAudioResumed, { passive: false });
    document.addEventListener('mousedown',  ensureAudioResumed, { passive: false });
    document.addEventListener('click',      ensureAudioResumed, { passive: false });

    // ─── Voice ───────────────────────────────────────────────────────────────
    function speak(text, langCode) {
        if (!('speechSynthesis' in window)) return;
        try {
            if (window.speechSynthesis.speaking) {
                window.speechSynthesis.cancel();
            }
            
            let targetLang = langCode || settings.language || 'en-US';
            if (targetLang === 'zh') {
                targetLang = 'zh-TW';
            }
            
            const isSilentUnlock = !text || text.trim() === '';
            const utteranceText = isSilentUnlock ? 'ready' : text;
            const u = new SpeechSynthesisUtterance(utteranceText);
            u.lang = targetLang;
            u.rate = 0.92; // Slightly slower, calmer voice pace
            if (isSilentUnlock) {
                u.volume = 0.0001;
            }
            
            const voices = cachedVoices.length > 0 ? cachedVoices : window.speechSynthesis.getVoices();
            if (voices && voices.length > 0) {
                let selectedVoice = null;
                // Premium voice keywords (female / Siri / Microsoft)
                const femaleKeywords = ['samantha', 'zira', 'tingting', 'mei-jia', 'sin-ji', 'yating', 'chaoji', 'xiaoxiao', 'xiaoyi', 'siri', 'female', 'karen', 'moira', 'tessa', 'google us english'];
                
                const langFamily = targetLang.split('-')[0].toLowerCase();
                const langVoices = voices.filter(v => v.lang.toLowerCase().startsWith(langFamily));
                
                if (langVoices.length > 0) {
                    for (const kw of femaleKeywords) {
                        const match = langVoices.find(v => v.name.toLowerCase().includes(kw));
                        if (match) {
                            selectedVoice = match;
                            break;
                        }
                    }
                    if (!selectedVoice) {
                        selectedVoice = langVoices[0];
                    }
                }
                if (selectedVoice) {
                    u.voice = selectedVoice;
                }
            }
            
            // Keep a reference to prevent garbage collection on mobile
            if (!window.activeSpeechUtterances) window.activeSpeechUtterances = [];
            window.activeSpeechUtterances.push(u);
            u.onend = u.onerror = () => {
                window.activeSpeechUtterances = window.activeSpeechUtterances.filter(item => item !== u);
            };
            
            window.speechSynthesis.speak(u);
        } catch (e) {}
    }

    // ─── Inspection ───────────────────────────────────────────────────────────
    let state              = 'idle';
    let spacePressed       = false;
    let holdTimeout        = null;
    let isInspection       = false;
    let inspectionStart    = 0;
    let inspectionInterval = null;
    let inspectionPenalty  = 0;   // 0 | '+2' | 'DNF'
    let voice8Spoken       = false;
    let voice12Spoken      = false;

    function startInspection() {
        state             = 'inspection';
        isInspection      = true;
        inspectionStart   = Date.now();
        inspectionPenalty = 0;
        voice8Spoken = voice12Spoken = false;
        if (timerContainer) { timerContainer.classList.remove('timer-ready'); timerContainer.classList.add('timer-inspection'); }
        timerDisplay.textContent = '15';
        if (decimalDisplay) decimalDisplay.textContent = '';

        // Warm up speech synthesis inside this synchronous user gesture to unlock it on iOS/iPadOS
        speak(' ');

        // ── Pre-schedule beeps on the AudioContext hardware clock ────────────
        cancelScheduledBeeps();
        if (settings.wcaVoice) {
            const ctx = getAudioCtx();
            if (ctx) {
                if (ctx.state === 'suspended') ctx.resume().catch(() => {});
                const now = ctx.currentTime;
                const b8a = scheduleBeepAt(now + 8,       880, 0.18, 0.7);
                const b8b = scheduleBeepAt(now + 8 + 0.22, 880, 0.18, 0.7);
                const b12a = scheduleBeepAt(now + 12,        660, 0.18, 0.7);
                const b12b = scheduleBeepAt(now + 12 + 0.22, 660, 0.18, 0.7);
                const b12c = scheduleBeepAt(now + 12 + 0.44, 660, 0.18, 0.7);
                [b8a, b8b, b12a, b12b, b12c].forEach(b => { if (b) scheduledBeeps.push(b); });
            }
        }

        // ── Display countdown + voice announcements ──────────────────────────
        // Voice is fired from INSIDE the setInterval so it stays within the
        // browser's audio-policy scope on iOS/iPadOS/Android.
        if (inspectionInterval) clearInterval(inspectionInterval);
        inspectionInterval = setInterval(() => {
            const elapsed   = (Date.now() - inspectionStart) / 1000;
            const remaining = 15 - elapsed;
            if (remaining > 0) {
                timerDisplay.textContent = Math.ceil(remaining).toString();
                // ── WCA Voice Alerts (gentle female voice) ──
                if (settings.wcaVoice) {
                    const isZh = settings.language === 'zh';
                    if (elapsed >= 8  && !voice8Spoken)  { speak(isZh ? '八秒' : '8 seconds', settings.language);  voice8Spoken  = true; }
                    if (elapsed >= 12 && !voice12Spoken) { speak(isZh ? '十二秒' : '12 seconds', settings.language); voice12Spoken = true; }
                }
            } else if (remaining > -2) {
                timerDisplay.textContent = '+2'; inspectionPenalty = '+2';
            } else {
                timerDisplay.textContent = 'DNF'; inspectionPenalty = 'DNF';
            }
        }, 100);
    }

    function stopInspection() {
        cancelScheduledBeeps();
        if (inspectionInterval) clearInterval(inspectionInterval);
        inspectionInterval = null; isInspection = false;
        if (timerContainer) timerContainer.classList.remove('timer-inspection');
    }

    // ─── Event Selection (Smooth PushState without page reload) ──────────────
    function handleEventChange(e) {
        currentEvent = e.target.value;
        const targetPage = EVENT_PAGE_MAP[currentEvent];
        if (targetPage) {
            try {
                history.pushState({ event: currentEvent }, '', targetPage);
            } catch (err) {
                // Ignore local file:// protocol pushState restriction
            }
        }
        if (window.Scramble) window.Scramble.setEvent(currentEvent);
        if      (currentEvent === '222' && window.Cube2State)   puzzleState = new window.Cube2State();
        else if (['333','333oh','333bf','333fm','333mbf'].includes(currentEvent) && window.CubeState) puzzleState = new window.CubeState();
        else if (['444','444bf'].includes(currentEvent) && window.CubeNxNState) puzzleState = new window.CubeNxNState(4);
        else if (['555','555bf'].includes(currentEvent) && window.CubeNxNState) puzzleState = new window.CubeNxNState(5);
        else if (currentEvent === '666' && window.CubeNxNState) puzzleState = new window.CubeNxNState(6);
        else if (currentEvent === '777' && window.CubeNxNState) puzzleState = new window.CubeNxNState(7);
        else puzzleState = null;
        if (eventSelect)       eventSelect.value = currentEvent;
        if (mobileEventSelect) mobileEventSelect.value = currentEvent;
        newScramble();
    }
    if (eventSelect)       eventSelect.addEventListener('change', handleEventChange);
    if (mobileEventSelect) mobileEventSelect.addEventListener('change', handleEventChange);

    window.addEventListener('popstate', () => {
        let path = window.location.pathname.replace(/\.html$/, '');
        if (path.length > 1) path = path.replace(/\/+$/, '');
        if (path === '' || path === '/index' || path === '/3x3') path = '/';
        for (const [evt, page] of Object.entries(EVENT_PAGE_MAP)) {
            if (page === path) {
                currentEvent = evt;
                if (eventSelect)       eventSelect.value = evt;
                if (mobileEventSelect) mobileEventSelect.value = evt;
                if (window.Scramble) window.Scramble.setEvent(currentEvent);
                if      (currentEvent === '222' && window.Cube2State)   puzzleState = new window.Cube2State();
                else if (['333','333oh','333bf','333fm','333mbf'].includes(currentEvent) && window.CubeState) puzzleState = new window.CubeState();
                else if (['444','444bf'].includes(currentEvent) && window.CubeNxNState) puzzleState = new window.CubeNxNState(4);
                else if (['555','555bf'].includes(currentEvent) && window.CubeNxNState) puzzleState = new window.CubeNxNState(5);
                else if (currentEvent === '666' && window.CubeNxNState) puzzleState = new window.CubeNxNState(6);
                else if (currentEvent === '777' && window.CubeNxNState) puzzleState = new window.CubeNxNState(7);
                else puzzleState = null;
                newScramble();
                break;
            }
        }
    });

    // ─── Manual Input Mode ────────────────────────────────────────────────────
    updateManualInputState();

    function updateManualInputState() {
        if (!timerContainer) return;
        let inp = document.getElementById('manual-entry-input');
        const hint = document.getElementById('timer-hint');
        if (!inp) {
            inp = document.createElement('input');
            inp.id = 'manual-entry-input'; inp.type = 'text'; inp.inputMode = 'decimal';
            inp.className = 'bg-transparent text-center font-mono font-bold text-5xl sm:text-7xl lg:text-9xl outline-none border-b-4 border-slate-200 focus:border-primary w-[80%] max-w-[400px] hidden text-slate-900 dark:text-white mb-8';
            inp.placeholder = '0.00'; inp.autocomplete = 'off';
            inp.addEventListener('keydown', e => {
                if (e.key === 'Enter' && inp.value.trim() !== '') { saveManualTime(inp.value); inp.value = ''; }
                e.stopPropagation();
            });
            inp.addEventListener('click',  e => e.stopPropagation());
            inp.addEventListener('keyup',  e => e.stopPropagation());
            timerContainer.appendChild(inp);
        }
        if (settings.manualInput) {
            if (timerDisplay)  timerDisplay.style.display = 'none';
            if (decimalDisplay) decimalDisplay.style.display = 'none';
            if (hint) hint.classList.add('opacity-0');
            inp.classList.remove('hidden'); setTimeout(() => inp.focus(), 100);
        } else {
            if (timerDisplay)  timerDisplay.style.display = '';
            if (decimalDisplay) decimalDisplay.style.display = '';
            if (hint) hint.classList.remove('opacity-0');
            inp.classList.add('hidden');
        }
    }

    async function saveManualTime(inputStr) {
        let seconds = 0, penalty = 0;
        let ts = inputStr.trim().toLowerCase();
        if (ts.endsWith('+') || ts.endsWith('+2')) { penalty = '+2'; ts = ts.replace(/\+2?$/, ''); }
        else if (ts === 'dnf' || ts.endsWith('dnf')) { penalty = 'DNF'; }
        if (penalty !== 'DNF') {
            const parts = ts.split(':');
            seconds = parts.length === 2 ? parseInt(parts[0]) * 60 + parseFloat(parts[1]) : parseFloat(ts);
        }
        if ((isNaN(seconds) || seconds < 0) && penalty !== 'DNF') return;
        const solve = {
            time:     Math.floor(seconds * 100 + 0.0001) / 100,
            scramble: document.getElementById('scramble-display')?.textContent || '',
            date:     new Date().toISOString(),
            penalty,
            event:    currentEvent
        };
        await persistSolve(solve);
    }

    let yellowHoldTimeout = null;

    document.addEventListener('keydown', e => {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        
        // ── Keyboard Shortcuts ──
        if (e.key === 'Escape') {
            if (state === 'running') {
                timer.stop();
                if (timerContainer) timerContainer.classList.remove('timer-running', 'timer-running-glow');
                state = 'idle';
                hideRunOverlay();
                showToast(getI18n('timer_cancelled') || 'Timer cancelled');
                return;
            }
            if (isInspection) {
                stopInspection();
                state = 'idle';
                if (timerContainer) timerContainer.classList.remove('timer-inspection');
                timer.reset();
                showToast(getI18n('inspection_cancelled') || 'Inspection cancelled');
                return;
            }
        }

        if (e.altKey && (e.key === '2' || e.code === 'Digit2')) {
            e.preventDefault();
            document.getElementById('penalty-plus2')?.click();
            return;
        }

        if (e.altKey && (e.key === 'd' || e.key === 'D' || e.code === 'KeyD')) {
            e.preventDefault();
            document.getElementById('penalty-dnf')?.click();
            return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (state === 'idle' || state === 'stopped') {
                e.preventDefault();
                document.getElementById('delete-solve')?.click();
                return;
            }
        }

        if (e.altKey && (e.key === 'n' || e.key === 'N' || e.code === 'KeyN')) {
            e.preventDefault();
            newScramble();
            return;
        }

        if (settings.manualInput) return;
        if (settings.stackmatEnabled && stackmatDecoder && stackmatDecoder.active && stackmatDecoder.hasSignal) return;

        if (e.code === 'Space') {
            e.preventDefault();
            ensureAudioResumed();
            if (state === 'running') {
                timer.stop();
                if (timerContainer) timerContainer.classList.remove('timer-running', 'timer-running-glow');
                state = 'stopped';
                hideRunOverlay();
            } else if ((state === 'idle' || state === 'inspection') && !spacePressed) {
                spacePressed = true;
                const delay = settings.holdDelay || 300;
                if (timerContainer) {
                    timerContainer.classList.remove('timer-holding', 'timer-holding-yellow', 'timer-ready-green');
                    timerContainer.classList.add('timer-holding-red');
                }
                
                yellowHoldTimeout = setTimeout(() => {
                    if (spacePressed && state !== 'running') {
                        if (timerContainer) {
                            timerContainer.classList.remove('timer-holding-red');
                            timerContainer.classList.add('timer-holding-yellow');
                        }
                    }
                }, Math.max(50, Math.floor(delay / 2)));

                holdTimeout = setTimeout(() => {
                    if (spacePressed && state !== 'running') {
                        if (timerContainer) {
                            timerContainer.classList.remove('timer-holding-red', 'timer-holding-yellow');
                            timerContainer.classList.add('timer-ready-green');
                        }
                        state = 'ready';
                        playBeep(1200, 0.08, 0.4); // Short ready chime
                    }
                }, delay);
            }
        }
    });

    document.addEventListener('keyup', e => {
        if (settings.manualInput) return;
        if (e.code !== 'Space') return;
        if (settings.stackmatEnabled && stackmatDecoder && stackmatDecoder.active && stackmatDecoder.hasSignal) return;
        
        spacePressed = false;
        clearTimeout(holdTimeout);
        clearTimeout(yellowHoldTimeout);

        if (state === 'ready') {
            if (timerContainer) {
                timerContainer.classList.remove('timer-holding-red', 'timer-holding-yellow', 'timer-ready-green');
            }
            if (settings.inspection && !isInspection) {
                startInspection();
                document.getElementById('timer-hint')?.classList.add('opacity-0');
            } else {
                if (timerContainer) {
                    timerContainer.classList.remove('timer-inspection');
                    timerContainer.classList.add('timer-running', 'timer-running-glow');
                }
                stopInspection();
                timer.start();
                state = 'running';
                showRunOverlay();
                document.getElementById('timer-hint')?.classList.add('opacity-0');
                playBeep(800, 0.06, 0.3); // Start beep
            }
        } else if (state === 'stopped') {
            state = 'idle';
            newScramble();
            inspectionPenalty = 0;
            document.getElementById('timer-hint')?.classList.remove('opacity-0');
        } else {
            if (timerContainer) {
                timerContainer.classList.remove('timer-holding-red', 'timer-holding-yellow', 'timer-ready-green');
            }
            if (isInspection) state = 'inspection';
            else if (settings.inspection) {
                startInspection();
                document.getElementById('timer-hint')?.classList.add('opacity-0');
            } else state = 'idle';
        }
    });

    // ─── Touch Events (Overlay approach for reliable tap-anywhere-to-stop) ─────
    // When the timer is RUNNING, a full-screen transparent overlay (#timer-running-overlay)
    // is shown at z-index 9999. Any touch/click on this overlay instantly stops the timer.
    // This guarantees the stop works regardless of scroll containers, z-index stacking,
    // nav bars, or other elements that could otherwise consume touch events.
    //
    // For non-running states (idle, inspection, ready, stopped), we use the normal
    // #timer-area listener for hold-to-start / reset logic.

    const touchArea = document.getElementById('timer-area');
    const runOverlay = document.getElementById('timer-running-overlay');
    let touchIsHolding = false;

    function showRunOverlay() { if (runOverlay) runOverlay.classList.remove('hidden'); }
    function hideRunOverlay() { if (runOverlay) runOverlay.classList.add('hidden'); }

    // ── Stop timer on ANY touch/click anywhere on the screen ──
    let justStopped = false;
    const stopTimer = (e) => {
        if (state === 'running') {
            e.preventDefault();
            e.stopPropagation();
            timer.stop();
            if (timerContainer) timerContainer.classList.remove('timer-running');
            state = 'stopped';
            justStopped = true;
            hideRunOverlay();
        }
    };
    document.addEventListener('touchstart', stopTimer, { capture: true, passive: false });
    document.addEventListener('mousedown',  stopTimer, { capture: true, passive: false });

    // Prevent the release of the stopping touch from triggering ghost-clicks on underlying elements
    const handleRelease = (e) => {
        if (justStopped) {
            e.preventDefault();
            e.stopPropagation();
            justStopped = false;
        }
    };
    document.addEventListener('touchend', handleRelease, { capture: true, passive: false });
    document.addEventListener('mouseup',  handleRelease, { capture: true, passive: false });

    // ── Timer-area touch: hold to start, reset ──
    if (touchArea) {
        touchArea.addEventListener('touchstart', e => {
            const tag = e.target.tagName;
            if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A'
                || e.target.closest('button') || e.target.closest('a') || e.target.closest('select')
                || e.target.closest('#timer-controls')) return;
            if (settings.manualInput) return;
            if (settings.stackmatEnabled && stackmatDecoder && stackmatDecoder.active && stackmatDecoder.hasSignal) return;
            if (state === 'running') return; // overlay handles this

            e.preventDefault();
            ensureAudioResumed();

            if (state === 'idle' || state === 'inspection') {
                touchIsHolding = true;
                if (timerContainer) timerContainer.classList.add('timer-holding');
                holdTimeout = setTimeout(() => {
                    if (touchIsHolding) {
                        if (timerContainer) { timerContainer.classList.remove('timer-holding'); timerContainer.classList.add('timer-ready'); }
                        state = 'ready';
                    }
                }, settings.holdDelay || 300);
            }
        }, { passive: false });

        touchArea.addEventListener('touchend', e => {
            const tag = e.target.tagName;
            if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'A'
                || e.target.closest('button') || e.target.closest('a') || e.target.closest('select')
                || e.target.closest('#timer-controls')) return;
            if (settings.manualInput) return;
            if (settings.stackmatEnabled && stackmatDecoder && stackmatDecoder.active && stackmatDecoder.hasSignal) return;

            clearTimeout(holdTimeout);
            touchIsHolding = false;

            if (state === 'ready') {
                if (settings.inspection && !isInspection) {
                    if (timerContainer) timerContainer.classList.remove('timer-ready');
                    startInspection(); document.getElementById('timer-hint')?.classList.add('opacity-0');
                } else {
                    if (timerContainer) { timerContainer.classList.remove('timer-ready','timer-inspection'); timerContainer.classList.add('timer-running'); }
                    stopInspection(); timer.start(); state = 'running';
                    showRunOverlay();
                    document.getElementById('timer-hint')?.classList.add('opacity-0');
                }
            } else if (state === 'stopped') {
                state = 'idle'; newScramble(); inspectionPenalty = 0;
                document.getElementById('timer-hint')?.classList.remove('opacity-0');
            } else {
                if (timerContainer) timerContainer.classList.remove('timer-holding','timer-ready','timer-running');
                if (isInspection) state = 'inspection';
                else if (settings.inspection) {
                    startInspection(); document.getElementById('timer-hint')?.classList.add('opacity-0');
                }
                else state = 'idle';
            }
        }, { passive: false });
    }

    // ─── Timer Stop Callback ──────────────────────────────────────────────────
    timer.onStop = async (time) => {
        // FIX Bug 3: inspectionPenalty !== 0 && inspectionPenalty !== 0 was a tautology — removed.
        const penalty = inspectionPenalty;
        inspectionPenalty = 0;

        const solve = {
            // FIX Bug "penalty inconsistency": ALWAYS store raw time, never modify it.
            // The penalty field controls display (+2 adds 2s, DNF shows DNF).
            time:     Math.floor(time * 100 + 0.0001) / 100,
            scramble: scrambleDisplay?.textContent || '',
            date:     new Date().toISOString(),
            event:    currentEvent,
            penalty
        };

        await persistSolve(solve);

        if (settings.resultVoice) {
            const sec = solve.time, min = Math.floor(sec / 60);
            const isZh = settings.language === 'zh';
            let txt = '';
            if (isZh) {
                const secPart = (sec % 60).toFixed(2);
                txt = min > 0 ? `${min} 分 ${secPart} 秒` : `${secPart} 秒`;
            } else {
                txt = min > 0 ? `${min} minute${min>1?'s':''} ${(sec%60).toFixed(2)} seconds` : `${sec.toFixed(2)} seconds`;
            }
            // Two-tone completion beep (scheduled immediately via AudioContext — reliable on mobile)
            playBeep(880,  0.12, 0.4);
            playBeep(1100, 0.15, 0.4); // this schedules slightly after because of the 0.01 offset
            setTimeout(() => speak(txt, settings.language), 350);
        }
    };

    // ─── Persist solve to IndexedDB and refresh UI ────────────────────────────
    async function persistSolve(solve) {
        // Calculate previous best before adding new solve
        const validPrevious = solves.filter(s => s.penalty !== 'DNF' && (s.event === solve.event || !s.event));
        const prevBest = validPrevious.length > 0 ? safeMin(validPrevious.map(s => s.penalty === '+2' ? s.time + 2 : s.time)) : Infinity;

        try {
            if (window.JrDB) {
                await window.JrDB.addSolve(solve);
                solves = await window.JrDB.getRecentSolves(200);
            } else {
                throw new Error('no JrDB');
            }
        } catch (err) {
            // IndexedDB failed — fallback to localStorage so the solve is never lost
            console.warn('[JrTimer] IDB error, using localStorage fallback:', err);
            try {
                const existing = JSON.parse(localStorage.getItem('jrtimer_solves') || '[]');
                if (!Array.isArray(existing)) throw new Error('bad data');
                existing.unshift(solve);
                localStorage.setItem('jrtimer_solves', JSON.stringify(existing));
                solves = existing.slice(0, 200);
            } catch (lsErr) {
                console.error('[JrTimer] localStorage fallback also failed:', lsErr);
                solves.unshift(solve);
            }
        }
        window.jrtimer_solves_live = solves;

        // PB Check
        const effectiveTime = solve.penalty === 'DNF' ? Infinity : (solve.penalty === '+2' ? solve.time + 2 : solve.time);
        if (effectiveTime < prevBest && effectiveTime !== Infinity) {
            playPBFanfareSound();
            const formattedPB = window.JrTimer ? window.JrTimer.formatTime(effectiveTime) : effectiveTime.toFixed(2);
            showToast((getI18n('new_pb') || '🎉 NEW PERSONAL BEST!') + ` ${formattedPB}`, true);
        }

        try { await updateUI(); } catch (uiErr) { console.error('[JrTimer] updateUI error:', uiErr); }
        window.dispatchEvent(new Event('solvesUpdated'));
        newScramble();
    }


    // ─── Scramble ─────────────────────────────────────────────────────────────
    function newScramble() {
        if (!window.Scramble || !scrambleDisplay) return;
        const s = window.Scramble.generate(currentEvent);

        // FIX Bug 5: Megaminx uses \n — use pre-wrap so it renders correctly without HTML injection
        if (currentEvent === 'minx') {
            scrambleDisplay.style.whiteSpace = 'pre-wrap';
        } else {
            scrambleDisplay.style.whiteSpace = '';
        }

        // Safe: textContent never interprets HTML, so no XSS possible here
        scrambleDisplay.textContent = s;

        // Scramble move count (ignore empty parts from \n splits)
        const moveCount = s.split(/\s+/).filter(Boolean).length;
        if (scrambleLengthDisplay) scrambleLengthDisplay.textContent = `${moveCount} moves`;

        const hasViz = ['222','333','333oh','333bf','333fm','333mbf','444','444bf','555','555bf','666','777'].includes(currentEvent);
        if (puzzleViz && cubeContainer) {
            if (hasViz) {
                cubeContainer.style.display = '';
                puzzleViz.setEvent(currentEvent); puzzleViz.render(currentEvent);
                if (puzzleState) { puzzleState.apply(s); puzzleViz.updateState(puzzleState.state); }
            } else {
                cubeContainer.style.display = 'none';
            }
        }
    }

    // ─── Stats Calculation ────────────────────────────────────────────────────
    function calcAoN(timesArr, n) {
        // timesArr is already filtered valid times (no DNF), newest-first
        if (timesArr.length < n) return '';
        const slice   = timesArr.slice(0, n).slice().sort((a, b) => a - b);
        const trimmed = slice.slice(1, n - 1);
        if (!trimmed.length) return '';
        return (trimmed.reduce((a, b) => a + b, 0) / trimmed.length).toFixed(2);
    }

    function calcAoNWithDNF(solvesArr, n) {
        // solvesArr may contain DNF; this is the WCA-correct version
        if (solvesArr.length < n) return '';
        const slice    = solvesArr.slice(0, n);
        const dnfCount = slice.filter(s => s.penalty === 'DNF').length;
        if (dnfCount > 1) return 'DNF';
        const nums = slice.map(s => {
            if (s.penalty === 'DNF') return Infinity;
            const t = parseFloat(s.time);
            return s.penalty === '+2' ? t + 2 : t;
        }).sort((a, b) => a - b);
        const trimmed = nums.slice(1, n - 1);
        const sum = trimmed.reduce((a, b) => a + b, 0);
        return (sum / trimmed.length).toFixed(2);
    }

    function calcBestAo(solvesArr, n) {
        if (solvesArr.length < n) return '';
        let best = Infinity;
        for (let i = 0; i <= solvesArr.length - n; i++) {
            const w        = solvesArr.slice(i, i + n);
            const dnfCount = w.filter(s => s.penalty === 'DNF').length;
            if (dnfCount > 1) continue;
            const nums    = w.map(s => {
                if (s.penalty === 'DNF') return Infinity;
                const t = parseFloat(s.time);
                return s.penalty === '+2' ? t + 2 : t;
            }).sort((a, b) => a - b);
            const trimmed = nums.slice(1, n - 1);
            const avg     = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
            if (avg < best) best = avg;
        }
        return best === Infinity ? '' : best.toFixed(2);
    }

    function calcAoAtIndex(startIndex, n) {
        // For the sidebar list: Ao5 for the solve at position startIndex in the solves array
        if (solves.length - startIndex < n) return '';
        const slice = solves.slice(startIndex, startIndex + n);
        return calcAoNWithDNF(slice, n);
    }

    // ─── Render Sidebar Solve List ────────────────────────────────────────────
    async function renderSolvesList() {
        if (!solvesList) return;

        // FIX Bug 8: use safeMin instead of Math.min(...times) to avoid call stack overflow
        const validTimes = solves.filter(s => s.penalty !== 'DNF').map(s => s.time);
        const bestTime   = safeMin(validTimes);

        // Total count from DB (may be > 200 in memory)
        let totalCount = solves.length;
        if (window.JrDB) {
            try { totalCount = await window.JrDB.getCount(); } catch {}
        }
        if (sessionCountDisplay) sessionCountDisplay.textContent = `${totalCount} ${getI18n('solves_count') || 'solves'}`;

        const header = `
            <div class="grid px-2 py-1.5 text-[9px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800" style="grid-template-columns: 24px 55px 45px 1fr; gap: 8px;">
                <div>#</div>
                <div>${escapeHtml(getI18n('time'))}</div>
                <div>Ao5</div>
                <div></div>
            </div>`;

        let rows = '';
        solves.slice(0, 50).forEach((solve, index) => {
            const num      = totalCount - index;
            const ao5      = calcAoAtIndex(index, 5);
            // FIX penalty display: show raw time for OK, time+2 for +2, DNF for DNF
            const dispTime = solve.penalty === 'DNF'  ? 'DNF'
                           : solve.penalty === '+2'   ? (solve.time + 2).toFixed(2) + '+'
                           : solve.time.toFixed(2);
            const effectiveTime = solve.penalty === 'DNF' ? Infinity
                                : solve.penalty === '+2'  ? solve.time + 2
                                : solve.time;
            const isPB     = effectiveTime === bestTime && effectiveTime !== Infinity;
            // FIX Bug 1: escapeHtml() on all user-sourced data before innerHTML injection
            const scramPrev = escapeHtml((solve.scramble || '').substring(0, 12)) + '…';
            const solveId  = solve.id != null ? solve.id : index;

            rows += `
                <div class="group grid items-center px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-all cursor-default ${isPB && index === 0 ? 'bg-primary/5 border border-primary/15' : ''}" style="grid-template-columns: 24px 55px 45px 1fr; gap: 8px;">
                    <span class="text-[10px] font-semibold text-slate-400 tabular-nums">${num}</span>
                    <span class="text-[13px] font-bold ${isPB ? 'text-primary' : 'text-slate-800 dark:text-white'} font-mono tabular-nums">${escapeHtml(dispTime)}</span>
                    <span class="text-xs text-slate-400 font-mono tabular-nums">${escapeHtml(ao5)}</span>
                    <button data-solve-id="${solveId}" data-scramble-idx="${index}"
                        class="scramble-preview-btn text-[9px] text-slate-400 hover:text-primary font-mono text-left transition-colors truncate"
                        title="${escapeHtml(getI18n('click_to_view_scramble'))}">
                        ${scramPrev}
                    </button>
                </div>`;
        });

        solvesList.innerHTML = header + rows;

        // Attach scramble preview handlers (safe: using data-attribute + textContent)
        solvesList.querySelectorAll('.scramble-preview-btn').forEach(btn => {
            btn.addEventListener('click', e => {
                const idx = parseInt(btn.getAttribute('data-scramble-idx'), 10);
                const scramble = (solves[idx] && solves[idx].scramble) || '';
                showScrambleModalWithText(scramble);
            });
        });
    }


    // ─── Update Stats Display ─────────────────────────────────────────────────
    function updateStats() {
        const validTimes = solves.filter(s => s.penalty !== 'DNF').map(s => s.time);

        if (validTimes.length > 0) {
            // FIX Bug 8: safeMin instead of Math.min(...validTimes)
            const best = safeMin(validTimes);
            const mean = validTimes.reduce((a, b) => a + b, 0) / validTimes.length;
            const ao5  = calcAoNWithDNF(solves, 5);
            const ao12 = calcAoNWithDNF(solves, 12);
            const ao100= calcAoNWithDNF(solves, 100);

            if (statsBest)         statsBest.textContent         = best.toFixed(2);
            if (sessionBestDisplay) sessionBestDisplay.textContent = best.toFixed(2);
            if (statsSessionBest)  statsSessionBest.textContent  = best.toFixed(2);
            if (sessionMeanDisplay) sessionMeanDisplay.textContent = mean.toFixed(2);
            if (statsMainAo100)    statsMainAo100.textContent    = ao100;
            if (statsAo5)          statsAo5.textContent          = ao5;
            if (statsAo12)         statsAo12.textContent         = ao12;
            if (mobileAo5)         mobileAo5.textContent         = ao5;
            if (mobileAo12)        mobileAo12.textContent        = ao12;
            if (mobileBest)        mobileBest.textContent        = best.toFixed(2);
            if (mobileAo100)       mobileAo100.textContent       = ao100;

            // Best Ao stats (from cached 200 solves — good enough for quick view)
            const bestAo5   = calcBestAo(solves, 5);
            const bestAo12  = calcBestAo(solves, 12);
            const bestAo100 = calcBestAo(solves, 100);
            if (statsBestAo5)   statsBestAo5.textContent   = bestAo5;
            if (statsBestAo12)  statsBestAo12.textContent  = bestAo12;
            if (statsBestAo100) statsBestAo100.textContent = bestAo100;
        } else {
            [statsBest, sessionBestDisplay, statsSessionBest, statsMainAo100, sessionMeanDisplay,
             statsAo5, statsAo12, statsBestAo5, statsBestAo12, statsBestAo100,
             mobileAo5, mobileAo12, mobileBest, mobileAo100].forEach(el => { if (el) el.textContent = ''; });
        }
    }

    async function updateUI() {
        updateStats();
        await renderSolvesList();
    }

    // ─── Scramble Buttons ─────────────────────────────────────────────────────
    document.getElementById('new-scramble-btn')?.addEventListener('click', newScramble);
    document.getElementById('copy-scramble-btn')?.addEventListener('click', () => {
        if (scrambleDisplay) navigator.clipboard.writeText(scrambleDisplay.textContent);
    });

    // ─── Penalty / Delete Buttons (acts on most recent solve) ────────────────
    // FIX: NEVER modify the stored .time field for penalties.
    // Store raw time always. Display layer adds +2 visually.
    //
    // FIX: Prevent touch events on these buttons and controls container from bubbling up to #timer-area,
    // which would otherwise misinterpret the tap as a timer start/reset gesture.
    ['penalty-plus2', 'penalty-dnf', 'delete-solve', 'timer-controls'].forEach(id => {
        const btn = document.getElementById(id);
        if (!btn) return;
        btn.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
        btn.addEventListener('touchend',   e => e.stopPropagation(), { passive: true });
    });
    document.getElementById('penalty-plus2')?.addEventListener('click', async () => {
        if (!solves.length) return;
        const s = solves[0];
        const newPenalty = s.penalty === '+2' ? 0 : '+2';
        if (window.JrDB && s.id != null) {
            await window.JrDB.updateSolveById(s.id, { penalty: newPenalty });
        } else {
            s.penalty = newPenalty;
            try { localStorage.setItem('jrtimer_solves', JSON.stringify(solves)); } catch {}
        }
        // Refresh in-memory cache
        if (window.JrDB) solves = await window.JrDB.getRecentSolves(200);
        window.jrtimer_solves_live = solves;
        await updateUI();
        window.dispatchEvent(new Event('solvesUpdated'));
        // Transition to idle so timer-area touchend doesn't misfire
        if (state === 'stopped') { state = 'idle'; newScramble(); inspectionPenalty = 0; }
    });

    document.getElementById('penalty-dnf')?.addEventListener('click', async () => {
        if (!solves.length) return;
        const s = solves[0];
        const newPenalty = s.penalty === 'DNF' ? 0 : 'DNF';
        if (window.JrDB && s.id != null) {
            await window.JrDB.updateSolveById(s.id, { penalty: newPenalty });
        } else {
            s.penalty = newPenalty;
            try { localStorage.setItem('jrtimer_solves', JSON.stringify(solves)); } catch {}
        }
        if (window.JrDB) solves = await window.JrDB.getRecentSolves(200);
        window.jrtimer_solves_live = solves;
        await updateUI();
        window.dispatchEvent(new Event('solvesUpdated'));
        if (state === 'stopped') { state = 'idle'; newScramble(); inspectionPenalty = 0; }
    });

    document.getElementById('delete-solve')?.addEventListener('click', async () => {
        if (!solves.length) return;
        const s = solves[0];
        if (window.JrDB && s.id != null) {
            await window.JrDB.deleteSolveById(s.id);
        } else {
            solves.shift();
            try { localStorage.setItem('jrtimer_solves', JSON.stringify(solves)); } catch {}
        }
        if (window.JrDB) solves = await window.JrDB.getRecentSolves(200);
        window.jrtimer_solves_live = solves;
        await updateUI();
        window.dispatchEvent(new Event('solvesUpdated'));
        // After deleting, go to idle so user can start fresh
        state = 'idle'; inspectionPenalty = 0;
    });

    // ─── Cross-module scramble modal ──────────────────────────────────────────
    function showScrambleModalWithText(text) {
        const el = document.getElementById('modal-scramble-text');
        if (el) {
            // Megaminx uses \n — render as pre-wrap
            if (text.includes('\n')) { el.style.whiteSpace = 'pre-wrap'; }
            else                     { el.style.whiteSpace = ''; }
            el.textContent = text; // textContent is safe — no HTML injection
        }
        if (window.toggleModal) window.toggleModal('scramble-modal');
    }
    window.showScrambleFromHistory = (text) => showScrambleModalWithText(text || '');

    // ─── Listen for external solve updates (e.g. analytics delete/edit) ───────
    window.addEventListener('solvesUpdated', async () => {
        solves = await window.JrDB.getRecentSolves(200);
        window.jrtimer_solves_live = solves;
        await updateUI();
    });

    // ─── Stackmat Integration ──────────────────────────────────────────────────
    const stackmatEnabledToggle = document.getElementById('stackmat-enabled-toggle');
    const stackmatControls      = document.getElementById('stackmat-controls');
    const stackmatConnectBtn     = document.getElementById('stackmat-connect-btn');
    const stackmatConnectLabel   = document.getElementById('stackmat-connect-label');
    const stackmatSettingsStatus = document.getElementById('stackmat-settings-status');
    const stackmatBadge          = document.getElementById('stackmat-badge');
    const stackmatDot            = document.getElementById('stackmat-dot');
    const stackmatStatusText     = document.getElementById('stackmat-status-text');
    const stackmatLiveTime       = document.getElementById('stackmat-live-time');
    const stackmatSignalBar      = document.getElementById('stackmat-signal-bar');
    const stackmatSignalLabel    = document.getElementById('stackmat-signal-label');
    const stackmatErrorDiv       = document.getElementById('stackmat-error');
    const stackmatErrorText      = document.getElementById('stackmat-error-text');

    function updateStackmatUI() {
        const enabled = !!settings.stackmatEnabled;
        if (stackmatEnabledToggle) stackmatEnabledToggle.checked = enabled;
        
        if (enabled) {
            stackmatControls?.classList.remove('hidden');
            stackmatBadge?.classList.remove('hidden');
            if (stackmatDecoder && stackmatDecoder.active) {
                if (stackmatConnectLabel) stackmatConnectLabel.textContent = getI18n('stackmat_disconnect') || 'Disconnect';
                if (stackmatLiveTime) stackmatLiveTime.classList.remove('hidden');
            } else {
                if (stackmatConnectLabel) stackmatConnectLabel.textContent = getI18n('stackmat_connect') || 'Connect';
                if (stackmatLiveTime) stackmatLiveTime.classList.add('hidden');
            }
        } else {
            stackmatControls?.classList.add('hidden');
            stackmatBadge?.classList.add('hidden');
            if (stackmatDecoder && stackmatDecoder.active) {
                stackmatDecoder.disconnect();
            }
        }
    }

    function initStackmat() {
        if (!window.StackmatDecoder) return;
        if (stackmatDecoder) return;

        stackmatDecoder = new window.StackmatDecoder();

        stackmatDecoder.onSignal = (hasSignal) => {
            if (hasSignal) {
                if (stackmatSettingsStatus) stackmatSettingsStatus.textContent = getI18n('stackmat_connected') || 'Connected';
                if (stackmatSignalBar) stackmatSignalBar.style.width = '100%';
                if (stackmatSignalLabel) stackmatSignalLabel.textContent = '100%';
            } else {
                if (stackmatSettingsStatus) stackmatSettingsStatus.textContent = getI18n('stackmat_no_signal') || 'No Signal';
                if (stackmatSignalBar) stackmatSignalBar.style.width = '0%';
                if (stackmatSignalLabel) stackmatSignalLabel.textContent = '0%';
                if (stackmatStatusText) stackmatStatusText.textContent = getI18n('stackmat_searching') || 'Searching for signal...';
                if (stackmatDot) {
                    stackmatDot.className = 'inline-block w-2 h-2 rounded-full bg-slate-400 flex-shrink-0';
                }
            }
        };

        stackmatDecoder.onStatus = (status, timeMs) => {
            const timeSec = timeMs / 1000;
            if (stackmatLiveTime) {
                stackmatLiveTime.textContent = timeSec.toFixed(2);
            }

            let statusText = '';
            let dotColor = 'bg-slate-400';
            
            switch (status) {
                case 0x20: // ST_IDLE
                    statusText = getI18n('stackmat_idle') || 'Idle';
                    dotColor = 'bg-blue-500';
                    if (state !== 'running') {
                        if (timerContainer) {
                            timerContainer.classList.remove('timer-holding', 'timer-ready', 'timer-running', 'timer-inspection');
                        }
                        timer.render(timeSec);
                    }
                    break;
                case 0x41: // ST_ARMS (Both hands on pads)
                    statusText = getI18n('stackmat_hands') || 'Ready';
                    dotColor = 'bg-green-500';
                    if (timerContainer) {
                        timerContainer.classList.remove('timer-holding', 'timer-running', 'timer-inspection');
                        timerContainer.classList.add('timer-ready');
                    }
                    timer.render(0);
                    break;
                case 0x4C: // ST_LEFT (Left hand only)
                case 0x52: // ST_RIGHT (Right hand only)
                    statusText = 'Hands on Pad';
                    dotColor = 'bg-amber-500';
                    if (timerContainer) {
                        timerContainer.classList.remove('timer-ready', 'timer-running', 'timer-inspection');
                        timerContainer.classList.add('timer-holding');
                    }
                    break;
                case 0x43: // ST_RUNNING (Counting up)
                    statusText = getI18n('stackmat_running') || 'Running';
                    dotColor = 'bg-red-500';
                    if (state !== 'running') {
                        state = 'running';
                        stopInspection();
                        if (timerContainer) {
                            timerContainer.classList.remove('timer-ready', 'timer-holding', 'timer-inspection');
                            timerContainer.classList.add('timer-running');
                            document.getElementById('timer-hint')?.classList.add('opacity-0');
                        }
                    }
                    timer.render(timeSec);
                    break;
                case 0x53: // ST_STOPPED
                    statusText = getI18n('stackmat_stopped') || 'Stopped';
                    dotColor = 'bg-emerald-500';
                    if (timerContainer) {
                        timerContainer.classList.remove('timer-running');
                    }
                    if (state === 'running') {
                        state = 'idle';
                        timer.render(timeSec);
                        // Save the solve exactly like a normal solve
                        const solve = {
                            time:     Math.floor(timeSec * 100 + 0.0001) / 100,
                            scramble: scrambleDisplay?.textContent || '',
                            date:     new Date().toISOString(),
                            event:    currentEvent,
                            penalty:  0
                        };
                        persistSolve(solve);
                    }
                    break;
            }

            if (stackmatStatusText) stackmatStatusText.textContent = statusText;
            if (stackmatDot) {
                stackmatDot.className = `inline-block w-2.5 h-2.5 rounded-full ${dotColor} flex-shrink-0 transition-colors`;
            }
            lastStackmatStatus = status;
        };

        stackmatDecoder.onError = (code) => {
            let msg = '';
            if (code === 'mic_denied') {
                msg = getI18n('stackmat_mic_denied') || 'Microphone access denied.';
            } else if (code === 'not_supported') {
                msg = getI18n('stackmat_not_supported') || 'Web Audio API not supported.';
            } else {
                msg = 'Error connecting to Stackmat.';
            }
            if (stackmatErrorText) stackmatErrorText.textContent = msg;
            stackmatErrorDiv?.classList.remove('hidden');
        };
    }

    if (stackmatEnabledToggle) {
        stackmatEnabledToggle.addEventListener('change', (e) => {
            settings.stackmatEnabled = e.target.checked;
            localStorage.setItem('jrtimer_settings', JSON.stringify(settings));
            if (settings.stackmatEnabled) {
                initStackmat();
            }
            updateStackmatUI();
        });
    }

    if (stackmatConnectBtn) {
        stackmatConnectBtn.addEventListener('click', async () => {
            initStackmat();
            if (!stackmatDecoder) return;

            stackmatErrorDiv?.classList.add('hidden');

            if (stackmatDecoder.active) {
                stackmatDecoder.disconnect();
                updateStackmatUI();
                if (stackmatSettingsStatus) stackmatSettingsStatus.textContent = getI18n('stackmat_no_signal') || 'No Signal';
            } else {
                if (stackmatSettingsStatus) stackmatSettingsStatus.textContent = getI18n('stackmat_searching') || 'Searching...';
                try {
                    await stackmatDecoder.connect();
                    updateStackmatUI();
                } catch (e) {
                    console.error('Stackmat connect failed:', e);
                }
            }
        });
    }

    window.addEventListener('settingsUpdated', () => {
        // Sync stackmat toggle with settings change
        try {
            const newSettings = JSON.parse(localStorage.getItem('jrtimer_settings') || '{}');
            settings.stackmatEnabled = !!newSettings.stackmatEnabled;
        } catch {}
        if (settings.stackmatEnabled) {
            initStackmat();
        }
        updateStackmatUI();
    });

    // Load initial state
    if (settings.stackmatEnabled) {
        initStackmat();
        updateStackmatUI();
    }

    // ─── Export & Import Solve Data ───
    window.exportSolvesJSON = async () => {
        try {
            const allSolves = window.JrDB ? await window.JrDB.getAllSolves() : solves;
            const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(allSolves, null, 2));
            const downloadAnchor = document.createElement('a');
            downloadAnchor.setAttribute("href", dataStr);
            downloadAnchor.setAttribute("download", `jrtimer_solves_${new Date().toISOString().slice(0, 10)}.json`);
            document.body.appendChild(downloadAnchor);
            downloadAnchor.click();
            downloadAnchor.remove();
            showToast(getI18n('export_success') || 'Solves exported to JSON successfully!');
        } catch (e) {
            console.error('Export failed', e);
            showToast('Export failed: ' + e.message);
        }
    };

    window.exportSolvesCSV = async () => {
        try {
            const allSolves = window.JrDB ? await window.JrDB.getAllSolves() : solves;
            let csv = "ID,Event,Time,Penalty,Scramble,Date\n";
            allSolves.forEach((s, idx) => {
                const id = s.id != null ? s.id : idx + 1;
                const event = s.event || '333';
                const time = s.time || 0;
                const penalty = s.penalty || '0';
                const scramble = `"${(s.scramble || '').replace(/"/g, '""')}"`;
                const date = s.date || '';
                csv += `${id},${event},${time},${penalty},${scramble},${date}\n`;
            });
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `jrtimer_solves_${new Date().toISOString().slice(0, 10)}.csv`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            showToast(getI18n('export_csv_success') || 'Solves exported to CSV successfully!');
        } catch (e) {
            console.error('CSV Export failed', e);
            showToast('CSV Export failed: ' + e.message);
        }
    };

    window.importSolvesJSON = async (jsonText) => {
        try {
            const parsed = JSON.parse(jsonText);
            if (!Array.isArray(parsed)) throw new Error('Invalid format: expected array of solves');
            let addedCount = 0;
            for (const item of parsed) {
                if (item && (typeof item.time === 'number' || typeof item.time === 'string')) {
                    const solve = {
                        time: parseFloat(item.time),
                        scramble: item.scramble || '',
                        date: item.date || new Date().toISOString(),
                        penalty: item.penalty || 0,
                        event: item.event || '333'
                    };
                    if (window.JrDB) await window.JrDB.addSolve(solve);
                    addedCount++;
                }
            }
            solves = window.JrDB ? await window.JrDB.getRecentSolves(200) : [];
            window.jrtimer_solves_live = solves;
            await updateUI();
            showToast(`Successfully imported ${addedCount} solves!`);
        } catch (e) {
            console.error('Import failed', e);
            showToast('Import failed: ' + e.message);
        }
    };

    // ─── Init ─────────────────────────────────────────────────────────────────
    await updateUI();
    newScramble();

    // ─── Source Code & Right Click Protection ──────────────────────────────────
    document.addEventListener('contextmenu', (e) => {
        e.preventDefault();
    });

    document.addEventListener('keydown', (e) => {
        // F12
        if (e.key === 'F12' || e.keyCode === 123) {
            e.preventDefault();
            return false;
        }
        // Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, Ctrl+Shift+K
        if (e.ctrlKey && e.shiftKey && (
            e.key === 'I' || e.keyCode === 73 || 
            e.key === 'J' || e.keyCode === 74 || 
            e.key === 'C' || e.keyCode === 67 ||
            e.key === 'K' || e.keyCode === 75
        )) {
            e.preventDefault();
            return false;
        }
        // Cmd+Opt+I, Cmd+Opt+J, Cmd+Opt+C, Cmd+Opt+K (Mac)
        if (e.metaKey && e.altKey && (
            e.key === 'i' || e.key === 'I' || e.keyCode === 73 ||
            e.key === 'j' || e.key === 'J' || e.keyCode === 74 ||
            e.key === 'c' || e.key === 'C' || e.keyCode === 67 ||
            e.key === 'k' || e.key === 'K' || e.keyCode === 75
        )) {
            e.preventDefault();
            return false;
        }
        // Ctrl+U or Cmd+U (View Source)
        if ((e.ctrlKey || e.metaKey) && (e.key === 'u' || e.key === 'U' || e.keyCode === 85)) {
            e.preventDefault();
            return false;
        }
        // Ctrl+S or Cmd+S (Save Page)
        if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S' || e.keyCode === 83)) {
            e.preventDefault();
            return false;
        }
    });

    // ─── Global Click/Tap to Stop Timer (Desktop mouse) ───
    document.addEventListener('mousedown', e => {
        if (settings.manualInput) return;
        if (settings.stackmatEnabled && stackmatDecoder && stackmatDecoder.active && stackmatDecoder.hasSignal) return;
        if (state === 'running') {
            if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || e.target.tagName === 'A' || e.target.closest('button') || e.target.closest('a')) return;
            e.preventDefault();
            timer.stop();
            if (timerContainer) timerContainer.classList.remove('timer-running');
            state = 'stopped';
            hideRunOverlay();
        }
    });

    // ─── Disable Text Selection Globally (Except Inputs) ───
    document.addEventListener('selectstart', e => {
        if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
            e.preventDefault();
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
