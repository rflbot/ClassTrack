// ClassTrack Lecture Capture Studio (Audio + Multilingual Timestamped Live Transcript + Snapshots + 4 MB Chunked Upload)
(() => {
    /** @type {any} */
    const win = window;
    /** @type {MediaRecorder | null} */
    let mediaRecorder = null;
    /** @type {BlobPart[]} */
    let audioChunks = [];
    /** @type {Blob | null} */
    let recordedAudioBlob = null;
    /** @type {MediaStream | null} */
    let cameraStream = null;
    let timerInterval = 0;
    let elapsedSeconds = 0;
    let isLiveTranscriptActive = false;

    const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks bypass Dev Tunnels nginx 413 limits

    /** @type {Array<{ blob: Blob, name: string, previewUrl: string, timestamp: number, caption: string }>} */
    const snapshots = [];

    const timerDisplay = document.getElementById('timerDisplay');
    const statusBadge = document.getElementById('recStatusBadge');
    const transcriptStatus = document.getElementById('lectureTranscriptStatus');
    const langSelect = document.getElementById('lectureTranscriptLang');
    const btnStartRec = document.getElementById('btnStartRec');
    const btnStopRec = document.getElementById('btnStopRec');
    const btnEnableCamera = document.getElementById('btnEnableCamera');
    const btnSnapBoard = document.getElementById('btnSnapBoard');
    const cameraPreview = document.getElementById('cameraPreview');
    const cameraPlaceholder = document.getElementById('cameraPlaceholder');
    const captureCanvas = document.getElementById('captureCanvas');
    const boardUploadFallback = document.getElementById('boardUploadFallback');
    const audioUploadFallback = document.getElementById('audioUploadFallback');
    const liveTranscript = document.getElementById('liveTranscript');
    const snapshotList = document.getElementById('snapshotList');
    const snapCount = document.getElementById('snapCount');
    const captureForm = document.getElementById('captureForm');
    const saveError = document.getElementById('saveError');
    const btnSaveSession = document.getElementById('btnSaveSession');
    const lectureTitle = document.getElementById('lectureTitle');
    const lectureCourse = document.getElementById('lectureCourse');
    const lectureNotes = document.getElementById('lectureNotes');

    function getSelectedLang() {
        return langSelect instanceof HTMLSelectElement ? langSelect.value : 'en';
    }

    function createUploadGuid() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            const v = c === 'x' ? r : (r & 0x3) | 0x8;
            return v.toString(16);
        });
    }

    /** @param {number} totalSec */
    function formatTime(totalSec = 0) {
        const safe = Math.max(0, Math.floor(totalSec));
        const h = Math.floor(safe / 3600);
        const m = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
        const s = String(safe % 60).padStart(2, '0');
        return h > 0 ? `${String(h).padStart(2, '0')}:${m}:${s}` : `${m}:${s}`;
    }

    /** @param {string} msg */
    function showError(msg = '') {
        if (!saveError) return;
        saveError.textContent = msg;
        saveError.classList.remove('d-none');
    }

    function clearError() {
        saveError?.classList.add('d-none');
    }

    /**
     * @param {number} status
     * @param {string} responseText
     */
    function formatServerError(status = 0, responseText = '') {
        if (responseText) {
            try {
                const parsed = JSON.parse(responseText);
                if (parsed && parsed.error) return `Save failed (HTTP ${status}): ${parsed.error}`;
            } catch { }

            const plain = responseText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (plain) return `Save failed (HTTP ${status}): ${plain.slice(0, 180)}`;
        }
        if (status === 502) return 'Server stopped (HTTP 502). Keep ClassTrack running in Visual Studio (use Ctrl + F5).';
        return `Save failed (HTTP ${status || 'Network Error'}).`;
    }

    /**
     * @param {Blob} blob
     * @param {string} tokenVal
     * @returns {Promise<string>}
     */
    async function uploadAudioInChunks(blob, tokenVal = '') {
        const uploadId = createUploadGuid();
        const totalChunks = Math.ceil(blob.size / CHUNK_SIZE);

        for (let idx = 0; idx < totalChunks; idx++) {
            const start = idx * CHUNK_SIZE;
            const end = Math.min(start + CHUNK_SIZE, blob.size);
            const slice = blob.slice(start, end);

            const chunkFd = new FormData();
            if (tokenVal) chunkFd.append('__RequestVerificationToken', tokenVal);
            chunkFd.append('uploadId', uploadId);
            chunkFd.append('chunkIndex', String(idx));
            chunkFd.append('chunk', slice, `chunk_${idx}.part`);

            const res = await fetch('/Lectures/UploadAudioChunk', {
                method: 'POST',
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    'RequestVerificationToken': tokenVal
                },
                body: chunkFd
            });

            if (!res.ok) {
                const txt = await res.text().catch(() => '');
                throw new Error(formatServerError(res.status, txt));
            }

            const pct = Math.round(((idx + 1) / totalChunks) * 100);
            if (btnSaveSession instanceof HTMLButtonElement) {
                btnSaveSession.textContent = `Uploading audio... ${pct}%`;
            }
        }

        return uploadId;
    }

    function renderSnapshots() {
        if (snapCount) snapCount.textContent = String(snapshots.length);
        if (!snapshotList) return;
        snapshotList.innerHTML = '';

        if (snapshots.length === 0) {
            snapshotList.innerHTML = `
                <div class="col-12 text-center text-secondary small py-4 border rounded">
                    No board snapshots captured yet.
                </div>`;
            return;
        }

        snapshots.forEach((snap, idx) => {
            const col = document.createElement('div');
            col.className = 'col-6 col-md-4';
            col.innerHTML = `
                <div class="card ct-card overflow-hidden h-100">
                    <img src="${snap.previewUrl}" class="w-100" style="height: 100px; object-fit: cover;" />
                    <div class="p-2">
                        <div class="d-flex justify-content-between align-items-center mb-1">
                            <span class="badge text-bg-secondary font-monospace">${formatTime(snap.timestamp)}</span>
                            <button type="button" class="btn btn-sm btn-link text-danger p-0 text-decoration-none" data-remove="${idx}">Remove</button>
                        </div>
                        <input type="text" class="form-control form-control-sm ct-input" data-caption="${idx}"
                               value="${snap.caption.replace(/"/g, '&quot;')}" placeholder="Caption..." />
                    </div>
                </div>`;
            snapshotList.appendChild(col);
        });

        snapshotList.querySelectorAll('[data-remove]').forEach((btn) => {
            if (!(btn instanceof HTMLElement)) return;
            btn.addEventListener('click', () => {
                const i = Number(btn.dataset.remove);
                if (!Number.isNaN(i) && snapshots[i]) {
                    URL.revokeObjectURL(snapshots[i].previewUrl);
                    snapshots.splice(i, 1);
                    renderSnapshots();
                }
            });
        });

        snapshotList.querySelectorAll('[data-caption]').forEach((input) => {
            if (!(input instanceof HTMLInputElement)) return;
            input.addEventListener('input', () => {
                const i = Number(input.dataset.caption);
                if (!Number.isNaN(i) && snapshots[i]) {
                    snapshots[i].caption = input.value;
                }
            });
        });
    }

    audioUploadFallback?.addEventListener('change', () => {
        if (!(audioUploadFallback instanceof HTMLInputElement)) return;
        const file = audioUploadFallback.files?.[0];
        if (!file) return;

        recordedAudioBlob = null;
        if (lectureTitle instanceof HTMLInputElement && !lectureTitle.value.trim()) {
            lectureTitle.value = file.name.replace(/\.[^/.]+$/, '');
        }

        const tempAudio = document.createElement('audio');
        tempAudio.preload = 'metadata';
        tempAudio.src = URL.createObjectURL(file);
        tempAudio.onloadedmetadata = () => {
            const secs = Math.round(tempAudio.duration || 0);
            if (secs > 0) {
                elapsedSeconds = secs;
                if (timerDisplay) timerDisplay.textContent = formatTime(secs);
            }
            if (statusBadge) {
                statusBadge.textContent = 'File Loaded';
                statusBadge.className = 'badge text-bg-info';
            }
            if (transcriptStatus) {
                transcriptStatus.textContent = `Loaded "${file.name}" (${formatTime(secs)}). Pick a language and click Auto-Transcribe.`;
            }
            URL.revokeObjectURL(tempAudio.src);
        };
    });

    btnStartRec?.addEventListener('click', async () => {
        clearError();
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioChunks = [];
            recordedAudioBlob = null;
            mediaRecorder = new MediaRecorder(stream);

            mediaRecorder.ondataavailable = (e) => {
                if (e.data && e.data.size > 0) audioChunks.push(e.data);
            };
            mediaRecorder.onstop = () => {
                recordedAudioBlob = new Blob(audioChunks, { type: 'audio/webm' });
                stream.getTracks().forEach((t) => t.stop());
            };

            mediaRecorder.start(1000);
            elapsedSeconds = 0;
            if (timerDisplay) timerDisplay.textContent = '00:00';
            timerInterval = window.setInterval(() => {
                elapsedSeconds++;
                if (timerDisplay) timerDisplay.textContent = formatTime(elapsedSeconds);
            }, 1000);

            if (statusBadge) {
                statusBadge.textContent = 'Recording';
                statusBadge.className = 'badge text-bg-danger';
            }
            if (btnStartRec instanceof HTMLButtonElement) btnStartRec.disabled = true;
            if (btnStopRec instanceof HTMLButtonElement) btnStopRec.disabled = false;

            if (liveTranscript instanceof HTMLTextAreaElement && win.ClassTrackVideoTranscript) {
                isLiveTranscriptActive = win.ClassTrackVideoTranscript.startLive(
                    liveTranscript,
                    transcriptStatus,
                    () => elapsedSeconds,
                    getSelectedLang()
                );
            }
        } catch {
            showError('Microphone unavailable. You can still upload an audio file below.');
        }
    });

    btnStopRec?.addEventListener('click', () => {
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
        }
        if (isLiveTranscriptActive && win.ClassTrackVideoTranscript) {
            win.ClassTrackVideoTranscript.stopLive(transcriptStatus);
            isLiveTranscriptActive = false;
        }
        if (timerInterval) {
            window.clearInterval(timerInterval);
            timerInterval = 0;
        }
        if (statusBadge) {
            statusBadge.textContent = 'Recorded';
            statusBadge.className = 'badge text-bg-success';
        }
        if (btnStartRec instanceof HTMLButtonElement) btnStartRec.disabled = false;
        if (btnStopRec instanceof HTMLButtonElement) btnStopRec.disabled = true;
    });

    btnEnableCamera?.addEventListener('click', async () => {
        clearError();
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
            });
            if (cameraPreview instanceof HTMLVideoElement) {
                cameraPreview.srcObject = cameraStream;
                cameraPreview.classList.remove('d-none');
            }
            cameraPlaceholder?.classList.add('d-none');
            if (btnSnapBoard instanceof HTMLButtonElement) btnSnapBoard.disabled = false;
            if (btnEnableCamera instanceof HTMLButtonElement) {
                btnEnableCamera.textContent = 'Camera Active';
                btnEnableCamera.disabled = true;
            }
        } catch {
            showError('Camera unavailable on this device. Use "Upload Board Image(s)" instead.');
        }
    });

    btnSnapBoard?.addEventListener('click', () => {
        if (!cameraStream || !(cameraPreview instanceof HTMLVideoElement) || !(captureCanvas instanceof HTMLCanvasElement)) {
            return;
        }
        captureCanvas.width = cameraPreview.videoWidth || 1280;
        captureCanvas.height = cameraPreview.videoHeight || 720;
        const ctx = captureCanvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(cameraPreview, 0, 0, captureCanvas.width, captureCanvas.height);

        captureCanvas.toBlob((blob) => {
            if (!blob) return;
            const nextNum = snapshots.length + 1;
            snapshots.push({
                blob,
                name: `snapshot_${nextNum}.jpg`,
                previewUrl: URL.createObjectURL(blob),
                timestamp: elapsedSeconds,
                caption: `Board #${nextNum}`
            });
            renderSnapshots();
        }, 'image/jpeg', 0.85);
    });

    boardUploadFallback?.addEventListener('change', () => {
        if (!(boardUploadFallback instanceof HTMLInputElement)) return;
        Array.from(boardUploadFallback.files || []).forEach((file) => {
            snapshots.push({
                blob: file,
                name: file.name,
                previewUrl: URL.createObjectURL(file),
                timestamp: elapsedSeconds,
                caption: file.name.replace(/\.[^/.]+$/, '')
            });
        });
        boardUploadFallback.value = '';
        renderSnapshots();
    });

    captureForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearError();
        if (!(captureForm instanceof HTMLFormElement)) return;

        const title = lectureTitle instanceof HTMLInputElement ? lectureTitle.value.trim() : '';
        if (!title) {
            showError('Please enter a lecture title.');
            return;
        }

        if (mediaRecorder && mediaRecorder.state === 'recording') {
            if (btnStopRec instanceof HTMLButtonElement) btnStopRec.click();
            await new Promise((r) => setTimeout(r, 400));
        }

        const tokenEl = captureForm.querySelector('input[name="__RequestVerificationToken"]');
        const token = tokenEl instanceof HTMLInputElement ? tokenEl.value : '';

        if (btnSaveSession instanceof HTMLButtonElement) {
            btnSaveSession.disabled = true;
            btnSaveSession.textContent = 'Saving...';
        }

        try {
            const formData = new FormData();
            if (token) formData.append('__RequestVerificationToken', token);
            formData.append('title', title);
            if (lectureCourse instanceof HTMLSelectElement && lectureCourse.value) {
                formData.append('courseId', lectureCourse.value);
            }
            formData.append('durationSeconds', String(elapsedSeconds));
            formData.append('notes', lectureNotes instanceof HTMLTextAreaElement ? lectureNotes.value : '');
            formData.append('transcriptText', liveTranscript instanceof HTMLTextAreaElement ? liveTranscript.value : '');

            const uploadedAudio = audioUploadFallback instanceof HTMLInputElement ? audioUploadFallback.files?.[0] : null;
            const audioBlob = uploadedAudio || recordedAudioBlob;
            const audioName = uploadedAudio ? uploadedAudio.name : 'lecture.webm';

            if (audioBlob) {
                if (audioBlob.size > CHUNK_SIZE) {
                    const chunkId = await uploadAudioInChunks(audioBlob, token);
                    formData.append('audioChunkUploadId', chunkId);
                    formData.append('audioOriginalFileName', audioName);
                    if (btnSaveSession instanceof HTMLButtonElement) {
                        btnSaveSession.textContent = 'Finalizing lecture...';
                    }
                } else {
                    formData.append('audioFile', audioBlob, audioName);
                }
            }

            snapshots.forEach((snap) => {
                formData.append('snapshotImages', snap.blob, snap.name);
                formData.append('snapshotTimestamps', String(snap.timestamp));
                formData.append('snapshotCaptions', snap.caption);
            });

            const res = await fetch('/Lectures/SaveCapture', {
                method: 'POST',
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    'RequestVerificationToken': token
                },
                body: formData
            });

            if (!res.ok) {
                const txt = await res.text().catch(() => '');
                throw new Error(formatServerError(res.status, txt));
            }

            const data = await res.json().catch(() => null);
            window.location.href = (data && data.redirectUrl) ? data.redirectUrl : '/Lectures';
        } catch (err) {
            showError(err instanceof Error ? err.message : 'Failed to save lecture.');
            if (btnSaveSession instanceof HTMLButtonElement) {
                btnSaveSession.disabled = false;
                btnSaveSession.textContent = 'Save Lecture Session';
            }
            console.error('Lecture save error:', err);
        }
    });
})();