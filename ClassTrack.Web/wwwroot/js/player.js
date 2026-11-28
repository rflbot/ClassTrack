(async function () {
    const sessionId = window.CLASSTRACK_SESSION_ID;
    const headerEl = document.getElementById('lectureHeader');
    const seekBadge = document.getElementById('seekLatencyBadge');
    const boardImg = document.getElementById('activeBoardImg');
    const placeholder = document.getElementById('noBoardPlaceholder');
    const stageCaption = document.getElementById('stageCaption');
    const zoomHint = document.getElementById('zoomHint');
    const lightbox = document.getElementById('boardLightbox');
    const lightboxImg = document.getElementById('lightboxImg');
    const rotateBoardBtn = document.getElementById('rotateBoardBtn');
    const closeLightboxBtn = document.getElementById('closeLightboxBtn');
    const audio = document.getElementById('audioPlayer');
    const playPauseBtn = document.getElementById('playPauseBtn');
    const prevPinBtn = document.getElementById('prevPinBtn');
    const nextPinBtn = document.getElementById('nextPinBtn');
    const timeDisplay = document.getElementById('timeDisplay');
    const speedSelect = document.getElementById('speedSelect');
    const slider = document.getElementById('timelineSlider');
    const pinsTrack = document.getElementById('pinsTrack');
    const thumbCarousel = document.getElementById('thumbCarousel');
    const markerCountLabel = document.getElementById('markerCountLabel');

    // Workspace elements
    const tabBoardNotes = document.getElementById('tabBoardNotes');
    const tabTranscript = document.getElementById('tabTranscript');
    const panelBoardNotes = document.getElementById('panelBoardNotes');
    const panelTranscript = document.getElementById('panelTranscript');
    const activeNoteLabel = document.getElementById('activeNoteLabel');
    const boardOcrTextarea = document.getElementById('boardOcrTextarea');
    const saveOcrNoteBtn = document.getElementById('saveOcrNoteBtn');
    const transcriptCountLabel = document.getElementById('transcriptCountLabel');
    const transcriptList = document.getElementById('transcriptList');

    let bundle = null;
    let markers = [];
    let transcripts = [];
    let totalDuration = 0;
    let activeMarkerIndex = -1;
    let currentRotation = 0;

    function formatMMSS(sec) {
        const s = Math.max(0, Math.floor(sec || 0));
        const m = Math.floor(s / 60).toString().padStart(2, '0');
        const rem = (s % 60).toString().padStart(2, '0');
        return `${m}:${rem}`;
    }

    function escapeHtml(text) {
        return (text || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    }

    // 1. Fetch Session Bundle from MSSQL
    try {
        const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/bundle`);
        if (!res.ok) throw new Error('Session not found');
        bundle = await res.json();
    } catch (err) {
        headerEl.textContent = 'Failed to load lecture';
        showToast('Could not load lecture from SQL Server.', 'error');
        return;
    }

    markers = bundle.markers || [];
    transcripts = bundle.transcripts || [];
    totalDuration = bundle.session.durationSeconds || 1;
    headerEl.textContent = `${bundle.session.courseCode}${bundle.session.title ? ': ' + bundle.session.title : ''}`;
    markerCountLabel.textContent = markers.length;
    transcriptCountLabel.textContent = transcripts.length;

    // Preload all board images into memory for instant <= 200ms pin switching
    markers.forEach(m => { const img = new Image(); img.src = m.imagePath; });

    audio.src = bundle.session.audioFilePath;
    audio.preservesPitch = true;
    slider.max = totalDuration;
    timeDisplay.textContent = `00:00 / ${formatMMSS(totalDuration)}`;

    audio.addEventListener('loadedmetadata', () => {
        if (isFinite(audio.duration) && audio.duration > 0) {
            totalDuration = audio.duration;
            slider.max = totalDuration;
            timeDisplay.textContent = `${formatMMSS(audio.currentTime)} / ${formatMMSS(totalDuration)}`;
            renderPins();
        }
    });

    // Workspace Tabs
    tabBoardNotes.addEventListener('click', () => {
        tabBoardNotes.classList.add('active');
        tabTranscript.classList.remove('active');
        panelBoardNotes.style.display = 'block';
        panelTranscript.style.display = 'none';
    });

    tabTranscript.addEventListener('click', () => {
        tabTranscript.classList.add('active');
        tabBoardNotes.classList.remove('active');
        panelTranscript.style.display = 'block';
        panelBoardNotes.style.display = 'none';
    });

    function syncNoteEditor(index) {
        if (index >= 0 && markers[index]) {
            const m = markers[index];
            activeNoteLabel.textContent = `Board #${index + 1} • ${formatMMSS(m.timestampOffset)}`;
            boardOcrTextarea.value = m.ocrExtractedText || '';
            boardOcrTextarea.disabled = false;
            saveOcrNoteBtn.disabled = false;
        } else {
            activeNoteLabel.textContent = 'No board snapshot selected';
            boardOcrTextarea.value = '';
            boardOcrTextarea.disabled = true;
            saveOcrNoteBtn.disabled = true;
        }
    }

    saveOcrNoteBtn.addEventListener('click', async () => {
        if (activeMarkerIndex < 0 || !markers[activeMarkerIndex]) return;
        const m = markers[activeMarkerIndex];
        const updatedText = boardOcrTextarea.value.trim();

        saveOcrNoteBtn.disabled = true;
        saveOcrNoteBtn.textContent = 'Saving...';
        try {
            const res = await fetch(`/api/sessions/markers/${encodeURIComponent(m.markerId)}/ocr`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ocrExtractedText: updatedText })
            });
            if (!res.ok) throw new Error('Save failed');
            m.ocrExtractedText = updatedText;
            showToast('Board notes saved to SQL Server.');
        } catch (err) {
            showToast('Failed to save board notes.', 'error');
        } finally {
            saveOcrNoteBtn.disabled = false;
            saveOcrNoteBtn.textContent = 'Save Notes';
        }
    });

    function renderTranscript() {
        if (!transcripts.length) {
            transcriptList.innerHTML = `<div style="font-size:0.85rem; color:var(--text-muted); padding:0.25rem 0;">No spoken transcript recorded for this lecture.</div>`;
            return;
        }

        transcriptList.innerHTML = transcripts.map(t => `
            <button class="transcript-item" onclick="window.classTrackSeekTo(${t.startOffset})">
                <span class="transcript-ts">${formatMMSS(t.startOffset)}</span>
                <span>${escapeHtml(t.segmentText)}</span>
            </button>
        `).join('');
    }

    // 2. Render Interactive Timeline Pins (FR-2.1) & Thumbnail Carousel
    function renderPins() {
        pinsTrack.innerHTML = '';
        thumbCarousel.innerHTML = '';

        markers.forEach((m, idx) => {
            const pct = Math.min(98, Math.max(2, (m.timestampOffset / totalDuration) * 100));

            const pin = document.createElement('button');
            pin.className = 'timeline-pin';
            pin.style.left = `${pct}%`;
            pin.textContent = formatMMSS(m.timestampOffset);
            pin.dataset.index = idx;
            pin.onclick = () => seekToMarker(idx);
            pinsTrack.appendChild(pin);

            const thumb = document.createElement('div');
            thumb.className = 'snap-thumb';
            thumb.style.cursor = 'pointer';
            thumb.dataset.index = idx;
            thumb.innerHTML = `<img src="${m.imagePath}" alt="Board ${idx + 1}" /><span>${formatMMSS(m.timestampOffset)}</span>`;
            thumb.onclick = () => seekToMarker(idx);
            thumbCarousel.appendChild(thumb);
        });

        if (markers.length > 0 && activeMarkerIndex === -1) {
            setActiveMarker(0);
        }
    }

    // 3. Swap Active Whiteboard Viewport (FR-2.3)
    function setActiveMarker(index) {
        if (index === activeMarkerIndex) return;
        activeMarkerIndex = index;

        if (index >= 0 && markers[index]) {
            const m = markers[index];
            boardImg.src = m.imagePath;
            boardImg.style.display = 'block';
            placeholder.style.display = 'none';
            stageCaption.textContent = `Marker at ${formatMMSS(m.timestampOffset)}`;
            stageCaption.style.display = 'block';
            zoomHint.style.display = 'block';
        } else {
            boardImg.style.display = 'none';
            placeholder.style.display = 'block';
            stageCaption.style.display = 'none';
            zoomHint.style.display = 'none';
        }

        syncNoteEditor(index);

        document.querySelectorAll('.timeline-pin').forEach(el => {
            el.classList.toggle('active', Number(el.dataset.index) === index);
        });
        document.querySelectorAll('.snap-thumb').forEach(el => {
            el.classList.toggle('active', Number(el.dataset.index) === index);
        });
    }

    // Lightbox Zoom & Rotate Handlers
    boardImg.addEventListener('click', () => {
        if (!boardImg.src) return;
        currentRotation = 0;
        lightboxImg.src = boardImg.src;
        lightboxImg.style.transform = 'rotate(0deg)';
        lightbox.classList.add('open');
    });

    rotateBoardBtn.addEventListener('click', () => {
        currentRotation = (currentRotation + 90) % 360;
        lightboxImg.style.transform = `rotate(${currentRotation}deg)`;
    });

    closeLightboxBtn.addEventListener('click', () => {
        lightbox.classList.remove('open');
    });

    lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) lightbox.classList.remove('open');
    });

    // 4. Seek to Pin within <= 200 ms (FR-2.2 & Section 5.1)
    function seekToMarker(index) {
        if (!markers[index]) return;
        const t0 = performance.now();
        const targetTime = markers[index].timestampOffset;

        audio.currentTime = targetTime;
        slider.value = targetTime;
        setActiveMarker(index);
        timeDisplay.textContent = `${formatMMSS(targetTime)} / ${formatMMSS(totalDuration)}`;

        const latency = Math.round(performance.now() - t0);
        seekBadge.textContent = `Last seek: ${latency} ms`;
    }

    // 5. Auto-Switch Whiteboard During Linear Playback (FR-2.3)
    function syncBoardToTime(currentTime) {
        let matchedIdx = -1;
        for (let i = 0; i < markers.length; i++) {
            if (markers[i].timestampOffset <= currentTime) {
                matchedIdx = i;
            } else {
                break;
            }
        }
        setActiveMarker(matchedIdx);
    }

    audio.addEventListener('timeupdate', () => {
        slider.value = audio.currentTime;
        timeDisplay.textContent = `${formatMMSS(audio.currentTime)} / ${formatMMSS(totalDuration)}`;
        syncBoardToTime(audio.currentTime);
    });

    slider.addEventListener('input', () => {
        const t = parseFloat(slider.value);
        audio.currentTime = t;
        timeDisplay.textContent = `${formatMMSS(t)} / ${formatMMSS(totalDuration)}`;
        syncBoardToTime(t);
    });

    // 6. Transport & Pitch-Preserved Playback Speed (FR-2.4)
    playPauseBtn.addEventListener('click', () => {
        if (audio.paused) {
            audio.play();
            playPauseBtn.textContent = 'Pause';
        } else {
            audio.pause();
            playPauseBtn.textContent = 'Play';
        }
    });

    audio.addEventListener('ended', () => { playPauseBtn.textContent = 'Play'; });

    prevPinBtn.addEventListener('click', () => {
        if (markers.length === 0) return;
        const nextIdx = Math.max(0, activeMarkerIndex - 1);
        seekToMarker(nextIdx);
    });

    nextPinBtn.addEventListener('click', () => {
        if (markers.length === 0) return;
        const nextIdx = Math.min(markers.length - 1, activeMarkerIndex + 1);
        seekToMarker(nextIdx);
    });

    speedSelect.addEventListener('change', () => {
        audio.preservesPitch = true;
        audio.playbackRate = parseFloat(speedSelect.value);
    });

    // Expose seek helper for Multimodal Search & Transcript Click
    window.classTrackSeekTo = function (seconds) {
        const t0 = performance.now();
        audio.currentTime = seconds;
        slider.value = seconds;
        syncBoardToTime(seconds);
        if (audio.paused) {
            audio.play().catch(() => { });
            playPauseBtn.textContent = 'Pause';
        }
        seekBadge.textContent = `Jump: ${Math.round(performance.now() - t0)} ms`;
    };

    // 7. Multimodal Keyword Search with Smart Snippets (UC-03)
    const searchInput = document.getElementById('searchInput');
    const searchBtn = document.getElementById('searchBtn');
    const searchMeta = document.getElementById('searchMeta');
    const searchResultsList = document.getElementById('searchResultsList');
    const runOcrBtn = document.getElementById('runOcrBtn');
    const ocrStatusText = document.getElementById('ocrStatusText');

    function buildSmartSnippet(text, query) {
        const lines = (text || '').split('\n').map(l => l.trim()).filter(Boolean);
        if (lines.length <= 3) return lines.join('\n');

        const lowerQ = query.toLowerCase();
        const hitIdx = lines.findIndex(l => l.toLowerCase().includes(lowerQ));
        if (hitIdx === -1) return lines.slice(0, 3).join('\n') + '\n...';

        const start = Math.max(0, hitIdx - 1);
        const end = Math.min(lines.length, hitIdx + 2);
        const slice = lines.slice(start, end);

        if (start > 0) slice.unshift('...');
        if (end < lines.length) slice.push('...');
        return slice.join('\n');
    }

    function highlightTerm(text, query) {
        const safe = escapeHtml(text);
        const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return safe.replace(new RegExp(`(${escaped})`, 'gi'), '<mark>$1</mark>');
    }

    async function executeSearch() {
        const q = searchInput.value.trim();
        if (q.length < 2 || q.length > 50) {
            showToast('Enter between 2 and 50 characters to search.', 'warn');
            return;
        }

        const t0 = performance.now();
        try {
            const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/search?q=${encodeURIComponent(q)}`);
            const results = await res.json();
            const ms = Math.round(performance.now() - t0);

            searchMeta.textContent = `${results.length} result${results.length === 1 ? '' : 's'} found in ${ms} ms`;

            if (!results.length) {
                searchResultsList.innerHTML = `<div class="card" style="color:var(--text-muted); font-size:0.88rem;">No matches found in board text or spoken audio.</div>`;
                return;
            }

            searchResultsList.innerHTML = results.map(r => {
                const isBoard = r.resultType === 'Board';
                const badgeClass = isBoard ? 'badge-board' : 'badge-audio';
                const snippet = buildSmartSnippet(r.matchedText, q);
                return `
                    <button class="search-result-card" onclick="window.classTrackSeekTo(${r.timestampOffset})">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
                            <span class="badge ${badgeClass}">${r.resultType} • ${formatMMSS(r.timestampOffset)}</span>
                            <span style="font-size:0.75rem; color:var(--accent);">Jump &rarr;</span>
                        </div>
                        <div style="font-size:0.88rem; line-height:1.5; white-space:pre-line;">${highlightTerm(snippet, q)}</div>
                    </button>
                `;
            }).join('');
        } catch (err) {
            showToast('Search failed.', 'error');
        }
    }

    searchBtn.addEventListener('click', executeSearch);
    searchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') executeSearch(); });

    runOcrBtn.addEventListener('click', async () => {
        runOcrBtn.disabled = true;
        runOcrBtn.textContent = 'Scanning...';
        await window.ClassTrackOCR.extractMissingMarkers(markers, (msg) => {
            ocrStatusText.textContent = msg;
        });
        syncNoteEditor(activeMarkerIndex);
        runOcrBtn.disabled = false;
        runOcrBtn.textContent = 'Scan Board Text (OCR)';
        showToast('Board OCR complete and saved to SQL Server!');
    });

    renderTranscript();
    renderPins();
})();