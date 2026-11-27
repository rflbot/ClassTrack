(async function () {
    const sessionId = crypto.randomUUID();
    const { courseCode, title } = window.CLASSTRACK_SESSION;

    const videoEl = document.getElementById('cameraPreview');
    const fallbackEl = document.getElementById('cameraFallback');
    const timerEl = document.getElementById('recTimer');
    const snapBtn = document.getElementById('snapBoardBtn');
    const endBtn = document.getElementById('endClassBtn');
    const snapsStrip = document.getElementById('snapsStrip');
    const snapCountEl = document.getElementById('snapCount');
    const latencyBadge = document.getElementById('latencyBadge');
    const canvas = document.getElementById('captureCanvas');

    let mediaRecorder = null;
    let audioChunks = [];
    let capturedMarkers = [];
    let transcriptSegments = [];
    let recognition = null;
    let isRecording = false;
    let sessionStartMs = 0;
    let timerInterval = null;
    let wakeLock = null;
    let cameraActive = false;

    function formatMMSS(sec) {
        const m = Math.floor(sec / 60).toString().padStart(2, '0');
        const s = Math.floor(sec % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    }

    // 1. Storage Exhaustion Check (< 200 MB block — FSD Section 7.2)
    if (navigator.storage && navigator.storage.estimate) {
        const { quota, usage } = await navigator.storage.estimate();
        const freeBytes = (quota || 0) - (usage || 0);
        if (quota && freeBytes < 200 * 1024 * 1024) {
            showToast('Storage below 200 MB. Please free device space before recording.', 'error');
            return;
        }
    }

    // 2. Request Microphone (Mandatory)
    let audioStream;
    try {
        audioStream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, sampleRate: 44100 }
        });
    } catch (err) {
        showToast('Microphone permission denied. Cannot start lecture recording.', 'error');
        return;
    }

    // 3. Request Rear Camera (Graceful fallback — FSD Section 7.2)
    try {
        const videoStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        });
        videoEl.srcObject = videoStream;
        cameraActive = true;
        snapBtn.disabled = false;
    } catch (err) {
        videoEl.style.display = 'none';
        fallbackEl.style.display = 'block';
        showToast('Camera unavailable. Continuing audio-only recording.', 'warn');
    }

    // 4. Start 64 kbps Mono Audio Recorder + Live STT (FSD Section 4.1)
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/mp4';

    mediaRecorder = new MediaRecorder(audioStream, { mimeType, audioBitsPerSecond: 64000 });
    mediaRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
            audioChunks.push(e.data);
            ClassTrackJournal.saveChunk(sessionId, e.data);
        }
    };

    mediaRecorder.start(5000);
    sessionStartMs = performance.now();
    isRecording = true;
    endBtn.disabled = false;

    // Live Speech-to-Text (Web Speech API) with live preview + interim fallback
    const liveBox = document.getElementById('liveTranscriptBox');
    let lastInterimText = '';
    let segmentStartSec = 0;

    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
        recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        recognition.onspeechstart = () => {
            segmentStartSec = Math.max(0, (performance.now() - sessionStartMs) / 1000);
        };

        recognition.onresult = (event) => {
            const endSec = Math.max(segmentStartSec, (performance.now() - sessionStartMs) / 1000);
            let interim = '';

            for (let i = event.resultIndex; i < event.results.length; i++) {
                const text = event.results[i][0].transcript.trim();
                if (event.results[i].isFinal && text) {
                    transcriptSegments.push({
                        segmentId: crypto.randomUUID(),
                        startOffset: Number(segmentStartSec.toFixed(1)),
                        endOffset: Number(endSec.toFixed(1)),
                        segmentText: text
                    });
                    liveBox.textContent = text;
                    lastInterimText = '';
                    segmentStartSec = endSec;
                } else {
                    interim += text + ' ';
                }
            }

            if (interim.trim()) {
                lastInterimText = interim.trim();
                liveBox.textContent = lastInterimText + '...';
            }
        };

        recognition.onerror = (e) => {
            if (e.error === 'network' || e.error === 'service-not-allowed') {
                liveBox.textContent = 'Live transcription blocked by this browser (use Chrome or Edge).';
            }
        };

        recognition.onend = () => { if (isRecording) try { recognition.start(); } catch { } };
        try { recognition.start(); } catch { }
    } else {
        liveBox.textContent = 'Live transcription not supported in this browser.';
    }

    if ('wakeLock' in navigator) {
        try { wakeLock = await navigator.wakeLock.request('screen'); } catch { }
    }

    timerInterval = setInterval(() => {
        const elapsed = Math.floor((performance.now() - sessionStartMs) / 1000);
        timerEl.textContent = formatMMSS(elapsed);
    }, 250);

    // 5. Snap Board Shutter (1080p, 80% JPEG, <= 500ms)
    snapBtn.addEventListener('click', () => {
        if (!cameraActive) return;
        const t0 = performance.now();
        const timestampOffset = Math.floor((t0 - sessionStartMs) / 1000);

        canvas.width = videoEl.videoWidth || 1920;
        canvas.height = videoEl.videoHeight || 1080;
        canvas.getContext('2d').drawImage(videoEl, 0, 0, canvas.width, canvas.height);

        canvas.toBlob((blob) => {
            if (!blob) return;
            const markerId = crypto.randomUUID();
            const latency = Math.round(performance.now() - t0);
            latencyBadge.textContent = `Last snap: ${latency} ms`;

            const marker = { markerId, timestampOffset, blob };
            capturedMarkers.push(marker);
            ClassTrackJournal.saveMarker({ markerId, sessionId, timestampOffset, blob });

            const thumbUrl = URL.createObjectURL(blob);
            const card = document.createElement('div');
            card.className = 'snap-thumb';
            card.innerHTML = `<img src="${thumbUrl}" alt="Board snap" /><span>${formatMMSS(timestampOffset)}</span>`;
            snapsStrip.prepend(card);
            snapCountEl.textContent = capturedMarkers.length;
        }, 'image/jpeg', 0.80);
    });

    // 6. End Class & Upload Audio + Markers + Transcripts to MSSQL
    endBtn.addEventListener('click', () => {
        isRecording = false;
        endBtn.disabled = true;
        snapBtn.disabled = true;
        endBtn.textContent = 'Saving...';
        clearInterval(timerInterval);
        if (lastInterimText) {
            const nowSec = Math.max(segmentStartSec, (performance.now() - sessionStartMs) / 1000);
            transcriptSegments.push({
                segmentId: crypto.randomUUID(),
                startOffset: Number(segmentStartSec.toFixed(1)),
                endOffset: Number(nowSec.toFixed(1)),
                segmentText: lastInterimText
            });
            lastInterimText = '';
        }
        if (recognition) try { recognition.stop(); } catch { }

        const durationSeconds = Math.max(1, Math.floor((performance.now() - sessionStartMs) / 1000));

        mediaRecorder.onstop = async () => {
            audioStream.getTracks().forEach(t => t.stop());
            if (videoEl.srcObject) videoEl.srcObject.getTracks().forEach(t => t.stop());
            if (wakeLock) try { await wakeLock.release(); } catch { }

            const audioBlob = new Blob(audioChunks, { type: mimeType });
            const form = new FormData();
            form.append('sessionId', sessionId);
            form.append('courseCode', courseCode);
            form.append('title', title);
            form.append('durationSeconds', durationSeconds.toString());
            form.append('audioFile', audioBlob, 'lecture.webm');
            form.append('markersJson', JSON.stringify(capturedMarkers.map(m => ({
                markerId: m.markerId,
                timestampOffset: m.timestampOffset
            }))));
            form.append('transcriptsJson', JSON.stringify(transcriptSegments));

            capturedMarkers.forEach((m, idx) => {
                form.append('markerImages', m.blob, `snap_${idx}.jpg`);
            });

            try {
                const res = await fetch('/api/sessions/upload', { method: 'POST', body: form });
                if (!res.ok) throw new Error('Upload failed');
                await ClassTrackJournal.clearAll();
                showToast('Lecture & transcript saved to SQL Server!');
                setTimeout(() => window.location.href = `/Home/Player?id=${encodeURIComponent(sessionId)}`, 600);
            } catch (err) {
                showToast('Saved locally in IndexedDB. Server upload failed.', 'error');
                endBtn.disabled = false;
                endBtn.textContent = 'Retry Save';
            }
        };

        mediaRecorder.stop();
    });
})();