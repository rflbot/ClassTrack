(() => {
    const cfg = window.CLASSTRACK_PLAYER;
    if (!cfg) return;

    const audio = document.getElementById('lectureAudio');
    const activeBoardImg = document.getElementById('activeBoardImg');
    const activeTimestampBadge = document.getElementById('activeTimestampBadge');
    const timelinePins = document.getElementById('timelinePins');
    const boardCaptionInput = document.getElementById('boardCaptionInput');
    const boardOcrInput = document.getElementById('boardOcrInput');
    const btnRunOcr = document.getElementById('btnRunOcr');
    const btnSaveBoardNotes = document.getElementById('btnSaveBoardNotes');
    const ocrStatus = document.getElementById('ocrStatus');
    const newSnapSeconds = document.getElementById('newSnapSeconds');

    let activeIndex = 0;

    function formatTime(sec) {
        const m = String(Math.floor(sec / 60)).padStart(2, '0');
        const s = String(Math.floor(sec % 60)).padStart(2, '0');
        return `${m}:${s}`;
    }

    // Apply user's saved default playback speed
    if (audio) {
        audio.playbackRate = cfg.defaultSpeed || 1.0;
        document.querySelectorAll('.ct-speed-btn').forEach(btn => {
            const spd = parseFloat(btn.dataset.speed);
            if (Math.abs(spd - audio.playbackRate) < 0.01) {
                btn.classList.replace('btn-outline-secondary', 'ct-btn-primary');
            }
            btn.addEventListener('click', () => {
                audio.playbackRate = spd;
                document.querySelectorAll('.ct-speed-btn').forEach(b => {
                    b.classList.remove('ct-btn-primary');
                    b.classList.add('btn-outline-secondary');
                });
                btn.classList.replace('btn-outline-secondary', 'ct-btn-primary');
            });
        });
    }

    function selectSnapshot(index, seekAudio = false) {
        if (!cfg.snapshots || cfg.snapshots.length === 0) return;
        activeIndex = index;
        const snap = cfg.snapshots[index];

        activeBoardImg.src = snap.imagePath;
        activeTimestampBadge.textContent = formatTime(snap.timestampSeconds);
        boardCaptionInput.value = snap.caption || '';
        boardOcrInput.value = snap.ocrText || '';
        ocrStatus.textContent = '';

        document.querySelectorAll('.ct-pin-btn').forEach((btn, i) => {
            btn.classList.toggle('ct-btn-primary', i === index);
            btn.classList.toggle('btn-outline-secondary', i !== index);
        });

        if (seekAudio && audio) {
            audio.currentTime = snap.timestampSeconds;
            audio.play().catch(() => { });
        }
    }

    // Render Timeline Pins
    if (timelinePins && cfg.snapshots.length > 0) {
        cfg.snapshots.forEach((snap, idx) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn btn-sm btn-outline-secondary ct-pin-btn font-monospace';
            btn.textContent = `${formatTime(snap.timestampSeconds)} · ${snap.caption || 'Board #' + (idx + 1)}`;
            btn.addEventListener('click', () => selectSnapshot(idx, true));
            timelinePins.appendChild(btn);
        });
        selectSnapshot(0, false);
    }

    // Auto-switch active whiteboard during audio playback
    if (audio) {
        audio.addEventListener('timeupdate', () => {
            const current = Math.floor(audio.currentTime);
            if (newSnapSeconds) newSnapSeconds.value = current;

            if (!cfg.snapshots || cfg.snapshots.length === 0) return;
            let matchedIdx = 0;
            for (let i = 0; i < cfg.snapshots.length; i++) {
                if (cfg.snapshots[i].timestampSeconds <= current) {
                    matchedIdx = i;
                }
            }
            if (matchedIdx !== activeIndex) {
                selectSnapshot(matchedIdx, false);
            }
        });
    }

    // Save edited caption & OCR text to SQL Server
    async function saveCurrentBoardNotes() {
        const snap = cfg.snapshots[activeIndex];
        if (!snap) return;

        const token = document.querySelector('input[name="__RequestVerificationToken"]').value;
        const formData = new FormData();
        formData.append('__RequestVerificationToken', token);
        formData.append('snapshotId', snap.id);
        formData.append('caption', boardCaptionInput.value);
        formData.append('ocrText', boardOcrInput.value);

        ocrStatus.textContent = 'Saving board notes...';
        try {
            const resp = await fetch(cfg.updateUrl, { method: 'POST', body: formData });
            if (!resp.ok) throw new Error('Save failed');
            snap.caption = boardCaptionInput.value;
            snap.ocrText = boardOcrInput.value;
            ocrStatus.textContent = 'Saved to database.';
        } catch {
            ocrStatus.textContent = 'Could not save board notes.';
        }
    }

    if (btnSaveBoardNotes) {
        btnSaveBoardNotes.addEventListener('click', saveCurrentBoardNotes);
    }

    // Run Tesseract.js OCR on active board snapshot
    async function runOcrOnActive() {
        const snap = cfg.snapshots[activeIndex];
        if (!snap) return;

        if (typeof Tesseract === 'undefined') {
            ocrStatus.textContent = 'OCR engine unavailable offline. You can type board text manually and save.';
            return;
        }

        btnRunOcr.disabled = true;
        ocrStatus.textContent = 'Scanning whiteboard image with Tesseract OCR...';
        try {
            const result = await Tesseract.recognize(snap.imagePath, 'eng');
            boardOcrInput.value = result.data.text.trim();
            await saveCurrentBoardNotes();
            ocrStatus.textContent = 'OCR complete and saved for multimodal search.';
        } catch {
            ocrStatus.textContent = 'OCR scan failed. Try a clearer image or enter text manually.';
        } finally {
            btnRunOcr.disabled = false;
        }
    }

    if (btnRunOcr) {
        btnRunOcr.addEventListener('click', runOcrOnActive);
    }

    // Auto-run OCR if user enabled it in Customize Settings and first snapshot has no OCR text yet
    if (cfg.autoRunOcr && cfg.snapshots.length > 0 && !cfg.snapshots[0].ocrText) {
        runOcrOnActive();
    }
})();