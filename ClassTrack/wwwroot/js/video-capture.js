// ClassTrack Video Vault Studio (Live Webcam/Mic + Multilingual Timestamped Transcript + 4 MB Chunked Upload)
(function () {
    const form = document.getElementById('videoStudioForm');
    const previewEl = document.getElementById('cameraPreview');
    const playbackEl = document.getElementById('recordedPreview');
    const timerEl = document.getElementById('recordTimer');
    const statusEl = document.getElementById('recorderStatus');
    const transcriptStatusEl = document.getElementById('transcriptStatus');
    const transcriptEl = document.getElementById('videoTranscript');
    const langSelectEl = document.getElementById('videoTranscriptLang');
    const modelSelectEl = document.getElementById('videoTranscriptModel');
    const titleEl = document.getElementById('videoTitle');
    const courseEl = document.getElementById('videoCourseId');
    const notesEl = document.getElementById('videoNotes');
    const durationEl = document.getElementById('videoDurationSeconds');
    const fileInputEl = document.getElementById('videoFileUpload');
    const subInputEl = document.getElementById('subtitleImportInput');
    const autoLiveCheck = document.getElementById('chkAutoLiveTranscript');

    const btnStartCam = document.getElementById('btnStartCamera');
    const btnSwitchCam = document.getElementById('btnSwitchCamera');
    const btnStartRec = document.getElementById('btnStartRecord');
    const btnStopRec = document.getElementById('btnStopRecord');
    const btnToggleLive = document.getElementById('btnToggleLiveTranscript');
    const btnAutoTranscribe = document.getElementById('btnAutoTranscribeFile');
    const btnSave = document.getElementById('btnSaveVideo');

    const progressWrap = document.getElementById('uploadProgressWrap');
    const progressBar = document.getElementById('uploadProgressBar');
    const progressText = document.getElementById('uploadProgressText');

    const CHUNK_SIZE = 4 * 1024 * 1024; // 4 MB chunks bypass Dev Tunnels nginx 413 limits

    /** @type {any} */
    const win = window;
    /** @type {MediaStream | null} */
    let mediaStream = null;
    /** @type {MediaRecorder | null} */
    let mediaRecorder = null;
    /** @type {BlobPart[]} */
    let recordedChunks = [];
    /** @type {Blob | null} */
    let recordedBlob = null;
    /** @type {Blob | null} */
    let thumbnailBlob = null;

    let timerInterval = 0;
    let elapsedSeconds = 0;
    let facingMode = 'environment';
    let isLiveTranscriptOn = false;

    function getSelectedLang() {
        return langSelectEl instanceof HTMLSelectElement ? langSelectEl.value : 'en';
    }

    function getSelectedModel() {
        return modelSelectEl instanceof HTMLSelectElement ? modelSelectEl.value : 'base';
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

    /** @param {number} totalSeconds */
    function formatTimer(totalSeconds = 0) {
        const hrs = Math.floor(totalSeconds / 3600);
        const mins = Math.floor((totalSeconds % 3600) / 60);
        const secs = totalSeconds % 60;
        if (hrs > 0) {
            return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    /**
     * @param {number} status
     * @param {string} responseText
     */
    function formatServerError(status = 0, responseText = '') {
        if (responseText) {
            try {
                const parsed = JSON.parse(responseText);
                if (parsed && parsed.error) return `Upload failed (HTTP ${status}): ${parsed.error}`;
            } catch { }

            const plain = responseText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            if (plain) return `Upload failed (HTTP ${status}): ${plain.slice(0, 180)}`;
        }
        if (status === 502) return 'Server stopped (HTTP 502). Keep ClassTrack running in Visual Studio (use Ctrl + F5).';
        return `Upload failed (HTTP ${status || 'Network Error'}).`;
    }

    /** @param {HTMLVideoElement} videoElement */
    function captureThumbnailFromVideo(videoElement) {
        if (!videoElement || !videoElement.videoWidth || !videoElement.videoHeight) return;
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = Math.round((videoElement.videoHeight / videoElement.videoWidth) * 480);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
            if (blob) thumbnailBlob = blob;
        }, 'image/jpeg', 0.8);
    }

    function stopMediaStream() {
        if (mediaStream) {
            mediaStream.getTracks().forEach((t) => t.stop());
            mediaStream = null;
        }
    }

    async function startCamera() {
        if (!(previewEl instanceof HTMLVideoElement)) return;
        stopMediaStream();

        try {
            mediaStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode },
                audio: true
            });
            previewEl.srcObject = mediaStream;
            previewEl.classList.remove('d-none');
            if (playbackEl instanceof HTMLVideoElement) playbackEl.classList.add('d-none');

            if (btnStartRec instanceof HTMLButtonElement) btnStartRec.disabled = false;
            if (statusEl) statusEl.textContent = 'Camera and microphone ready.';
        } catch (err) {
            console.error(err);
            if (statusEl) statusEl.textContent = 'Camera/mic unavailable. You can still upload a video file below.';
        }
    }

    function startRecording() {
        if (!mediaStream) return;
        recordedChunks = [];
        recordedBlob = null;
        thumbnailBlob = null;
        elapsedSeconds = 0;

        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
            ? 'video/webm;codecs=vp8,opus'
            : 'video/webm';

        mediaRecorder = new MediaRecorder(mediaStream, { mimeType });

        mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) recordedChunks.push(e.data);
        };

        mediaRecorder.onstop = () => {
            recordedBlob = new Blob(recordedChunks, { type: 'video/webm' });
            if (durationEl instanceof HTMLInputElement) {
                durationEl.value = String(elapsedSeconds);
            }

            if (playbackEl instanceof HTMLVideoElement) {
                playbackEl.src = URL.createObjectURL(recordedBlob);
                playbackEl.classList.remove('d-none');
            }
            if (previewEl instanceof HTMLVideoElement) {
                previewEl.classList.add('d-none');
            }
            if (statusEl) {
                statusEl.textContent = `Recorded ${formatTimer(elapsedSeconds)}. Review below and click Save Video.`;
            }
        };

        if (previewEl instanceof HTMLVideoElement) {
            captureThumbnailFromVideo(previewEl);
        }

        mediaRecorder.start(1000);
        if (timerEl) timerEl.textContent = '00:00';
        timerInterval = window.setInterval(() => {
            elapsedSeconds += 1;
            if (timerEl) timerEl.textContent = formatTimer(elapsedSeconds);
        }, 1000);

        if (btnStartRec instanceof HTMLButtonElement) btnStartRec.disabled = true;
        if (btnStopRec instanceof HTMLButtonElement) btnStopRec.disabled = false;
        if (statusEl) statusEl.textContent = 'Recording video...';

        if (
            autoLiveCheck instanceof HTMLInputElement &&
            autoLiveCheck.checked &&
            transcriptEl instanceof HTMLTextAreaElement &&
            win.ClassTrackVideoTranscript
        ) {
            isLiveTranscriptOn = win.ClassTrackVideoTranscript.startLive(
                transcriptEl,
                transcriptStatusEl,
                () => elapsedSeconds,
                getSelectedLang()
            );
            if (isLiveTranscriptOn && btnToggleLive) {
                btnToggleLive.textContent = 'Stop Live Transcript';
            }
        }
    }

    function stopRecording() {
        if (timerInterval) {
            window.clearInterval(timerInterval);
            timerInterval = 0;
        }
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
        }
        if (isLiveTranscriptOn && win.ClassTrackVideoTranscript) {
            win.ClassTrackVideoTranscript.stopLive(transcriptStatusEl);
            isLiveTranscriptOn = false;
            if (btnToggleLive) btnToggleLive.textContent = 'Start Live Transcript';
        }
        if (btnStartRec instanceof HTMLButtonElement) btnStartRec.disabled = false;
        if (btnStopRec instanceof HTMLButtonElement) btnStopRec.disabled = true;
        stopMediaStream();
    }

    /**
     * @param {Blob} blob
     * @param {string} tokenVal
     * @returns {Promise<string>}
     */
    async function uploadFileInChunks(blob, tokenVal = '') {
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

            const res = await fetch('/Videos/UploadChunk', {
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
            if (progressBar) progressBar.style.width = `${pct}%`;
            if (progressText) {
                progressText.textContent = `Uploading video... ${pct}% (chunk ${idx + 1}/${totalChunks})`;
            }
        }

        return uploadId;
    }

    btnStartCam?.addEventListener('click', startCamera);

    btnSwitchCam?.addEventListener('click', () => {
        facingMode = facingMode === 'environment' ? 'user' : 'environment';
        startCamera();
    });

    btnStartRec?.addEventListener('click', startRecording);
    btnStopRec?.addEventListener('click', stopRecording);

    btnToggleLive?.addEventListener('click', () => {
        if (!(transcriptEl instanceof HTMLTextAreaElement) || !win.ClassTrackVideoTranscript) return;
        if (!isLiveTranscriptOn) {
            isLiveTranscriptOn = win.ClassTrackVideoTranscript.startLive(
                transcriptEl,
                transcriptStatusEl,
                () => elapsedSeconds,
                getSelectedLang()
            );
            if (isLiveTranscriptOn) btnToggleLive.textContent = 'Stop Live Transcript';
        } else {
            win.ClassTrackVideoTranscript.stopLive(transcriptStatusEl);
            isLiveTranscriptOn = false;
            btnToggleLive.textContent = 'Start Live Transcript';
        }
    });

    fileInputEl?.addEventListener('change', () => {
        if (!(fileInputEl instanceof HTMLInputElement)) return;
        const file = fileInputEl.files?.[0];
        if (!file) return;

        recordedBlob = null;
        if (titleEl instanceof HTMLInputElement && !titleEl.value.trim()) {
            titleEl.value = file.name.replace(/\.[^/.]+$/, '');
        }

        const tempVideo = document.createElement('video');
        tempVideo.preload = 'metadata';
        tempVideo.muted = true;
        tempVideo.src = URL.createObjectURL(file);

        tempVideo.onloadedmetadata = () => {
            const secs = Math.round(tempVideo.duration || 0);
            if (durationEl instanceof HTMLInputElement) durationEl.value = String(secs);
            const mb = (file.size / (1024 * 1024)).toFixed(1);
            if (statusEl) statusEl.textContent = `Selected "${file.name}" (${formatTimer(secs)}, ${mb} MB).`;
            tempVideo.currentTime = Math.min(1, secs / 2);
        };

        tempVideo.onseeked = () => {
            captureThumbnailFromVideo(tempVideo);
            URL.revokeObjectURL(tempVideo.src);
        };
    });

    subInputEl?.addEventListener('change', () => {
        if (!(subInputEl instanceof HTMLInputElement) || !(transcriptEl instanceof HTMLTextAreaElement)) return;
        const file = subInputEl.files?.[0] || null;
        if (file && win.ClassTrackVideoTranscript) {
            win.ClassTrackVideoTranscript.importSubtitleFile(file, transcriptEl, transcriptStatusEl);
        }
    });

    btnAutoTranscribe?.addEventListener('click', () => {
        if (!(transcriptEl instanceof HTMLTextAreaElement) || !win.ClassTrackVideoTranscript) return;
        const uploadedFile = fileInputEl instanceof HTMLInputElement ? fileInputEl.files?.[0] : null;
        /** @type {File | null} */
        let sourceFile = uploadedFile || null;

        if (!sourceFile && recordedBlob) {
            sourceFile = new File([recordedBlob], 'recording.webm', { type: 'video/webm' });
        }

        if (!sourceFile) {
            if (transcriptStatusEl) transcriptStatusEl.textContent = 'Record a clip or choose a video file first.';
            return;
        }

        const btn = btnAutoTranscribe instanceof HTMLButtonElement ? btnAutoTranscribe : null;
        win.ClassTrackVideoTranscript.transcribeMediaSource(
            sourceFile,
            transcriptEl,
            transcriptStatusEl,
            btn,
            null,
            getSelectedModel(),
            getSelectedLang()
        );
    });

    form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!(form instanceof HTMLFormElement)) return;

        const titleVal = titleEl instanceof HTMLInputElement ? titleEl.value.trim() : '';
        if (!titleVal) {
            if (statusEl) statusEl.textContent = 'Please enter a video title.';
            return;
        }

        const uploadedFile = fileInputEl instanceof HTMLInputElement ? fileInputEl.files?.[0] : null;
        const sourceBlob = uploadedFile || recordedBlob;
        const sourceName = uploadedFile ? uploadedFile.name : `recording_${Date.now()}.webm`;

        if (!sourceBlob) {
            if (statusEl) statusEl.textContent = 'Please record a video or select a video file to upload.';
            return;
        }

        const tokenInput = form.querySelector('input[name="__RequestVerificationToken"]');
        const tokenVal = tokenInput instanceof HTMLInputElement ? tokenInput.value : '';

        if (btnSave instanceof HTMLButtonElement) btnSave.disabled = true;
        if (progressBar) progressBar.style.width = '0%';
        if (progressText) progressText.textContent = 'Starting upload...';
        progressWrap?.classList.remove('d-none');

        try {
            const fd = new FormData();
            if (tokenVal) fd.append('__RequestVerificationToken', tokenVal);
            fd.append('title', titleVal);
            if (courseEl instanceof HTMLSelectElement && courseEl.value) {
                fd.append('courseId', courseEl.value);
            }
            if (notesEl instanceof HTMLTextAreaElement) fd.append('notes', notesEl.value);
            if (transcriptEl instanceof HTMLTextAreaElement) fd.append('transcriptText', transcriptEl.value);
            if (durationEl instanceof HTMLInputElement) fd.append('durationSeconds', durationEl.value || '0');

            if (sourceBlob.size > CHUNK_SIZE) {
                const chunkUploadId = await uploadFileInChunks(sourceBlob, tokenVal);
                fd.append('chunkUploadId', chunkUploadId);
                fd.append('originalFileName', sourceName);
                if (progressText) progressText.textContent = 'Finalizing video in Video Vault...';
            } else {
                fd.append('videoFile', sourceBlob, sourceName);
                if (progressBar) progressBar.style.width = '60%';
                if (progressText) progressText.textContent = 'Uploading video...';
            }

            if (thumbnailBlob) {
                fd.append('thumbnailFile', thumbnailBlob, 'thumb.jpg');
            }

            const res = await fetch(form.action, {
                method: 'POST',
                headers: {
                    'X-Requested-With': 'XMLHttpRequest',
                    'RequestVerificationToken': tokenVal
                },
                body: fd
            });

            if (!res.ok) {
                const txt = await res.text().catch(() => '');
                throw new Error(formatServerError(res.status, txt));
            }

            if (progressBar) progressBar.style.width = '100%';
            const data = await res.json().catch(() => null);
            window.location.href = (data && data.redirectUrl) ? data.redirectUrl : '/Videos';
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Upload failed.';
            if (btnSave instanceof HTMLButtonElement) btnSave.disabled = false;
            if (progressText) progressText.textContent = msg;
            if (statusEl) statusEl.textContent = msg;
            console.error('Video upload error:', err);
        }
    });
})();