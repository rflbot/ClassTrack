(() => {
    let stream = null;
    let recorder = null;
    let chunks = [];
    let recordedBlob = null;
    let thumbnailBlob = null;
    let timer = null;
    let elapsedSeconds = 0;

    const livePreview = document.getElementById('liveVideoPreview');
    const recordedPlayback = document.getElementById('recordedPlayback');
    const placeholder = document.getElementById('videoPlaceholder');
    const thumbCanvas = document.getElementById('thumbCanvas');
    const videoTimer = document.getElementById('videoTimer');
    const videoStatus = document.getElementById('videoStatus');
    const btnInitCam = document.getElementById('btnInitVideoCam');
    const btnStart = document.getElementById('btnStartVideo');
    const btnStop = document.getElementById('btnStopVideo');
    const uploadFallback = document.getElementById('videoUploadFallback');
    const form = document.getElementById('videoForm');
    const errorBox = document.getElementById('videoSaveError');
    const btnSave = document.getElementById('btnSaveVideo');

    function formatTime(sec) {
        const m = String(Math.floor(sec / 60)).padStart(2, '0');
        const s = String(sec % 60).padStart(2, '0');
        return `${m}:${s}`;
    }

    function showError(msg) {
        errorBox.textContent = msg;
        errorBox.classList.remove('d-none');
    }

    function clearError() {
        errorBox.classList.add('d-none');
    }

    function captureThumbnailFromVideo(videoEl) {
        return new Promise((resolve) => {
            try {
                thumbCanvas.width = videoEl.videoWidth || 640;
                thumbCanvas.height = videoEl.videoHeight || 360;
                thumbCanvas.getContext('2d').drawImage(videoEl, 0, 0, thumbCanvas.width, thumbCanvas.height);
                thumbCanvas.toBlob(blob => resolve(blob), 'image/jpeg', 0.8);
            } catch {
                resolve(null);
            }
        });
    }

    // Enable Camera + Mic
    btnInitCam.addEventListener('click', async () => {
        clearError();
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: true
            });
            livePreview.srcObject = stream;
            livePreview.classList.remove('d-none');
            recordedPlayback.classList.add('d-none');
            placeholder.classList.add('d-none');
            btnStart.disabled = false;
            btnInitCam.textContent = 'Camera Active';
            btnInitCam.disabled = true;
            videoStatus.textContent = 'Ready';
        } catch {
            showError('Camera or microphone unavailable. You can upload a video file on the left instead.');
        }
    });

    // Start Video Recording
    btnStart.addEventListener('click', () => {
        if (!stream) return;
        clearError();
        chunks = [];
        recordedBlob = null;
        thumbnailBlob = null;

        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
            ? 'video/webm;codecs=vp8,opus'
            : (MediaRecorder.isTypeSupported('video/mp4') ? 'video/mp4' : 'video/webm');

        recorder = new MediaRecorder(stream, { mimeType });
        recorder.ondataavailable = e => {
            if (e.data.size > 0) chunks.push(e.data);
        };
        recorder.onstop = () => {
            recordedBlob = new Blob(chunks, { type: mimeType });
            recordedPlayback.src = URL.createObjectURL(recordedBlob);
            livePreview.classList.add('d-none');
            recordedPlayback.classList.remove('d-none');
        };

        recorder.start(1000);
        elapsedSeconds = 0;
        videoTimer.textContent = '00:00';
        timer = setInterval(() => {
            elapsedSeconds++;
            videoTimer.textContent = formatTime(elapsedSeconds);
        }, 1000);

        videoStatus.textContent = 'Recording';
        videoStatus.className = 'badge text-bg-danger';
        btnStart.disabled = true;
        btnStop.disabled = false;
    });

    // Stop Recording & Grab Thumbnail
    btnStop.addEventListener('click', async () => {
        thumbnailBlob = await captureThumbnailFromVideo(livePreview);
        if (recorder && recorder.state !== 'inactive') {
            recorder.stop();
        }
        clearInterval(timer);
        videoStatus.textContent = 'Recorded';
        videoStatus.className = 'badge text-bg-success';
        btnStart.disabled = false;
        btnStop.disabled = true;
    });

    // Preview Uploaded File & Detect Duration
    uploadFallback.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        clearError();
        recordedPlayback.src = URL.createObjectURL(file);
        recordedPlayback.classList.remove('d-none');
        livePreview.classList.add('d-none');
        placeholder.classList.add('d-none');
        recordedPlayback.onloadedmetadata = () => {
            if (isFinite(recordedPlayback.duration)) {
                elapsedSeconds = Math.round(recordedPlayback.duration);
                videoTimer.textContent = formatTime(elapsedSeconds);
            }
        };
    });

    // Submit Video Clip to Server
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearError();

        const title = document.getElementById('videoTitle').value.trim();
        if (!title) {
            showError('Please enter a video title.');
            return;
        }

        if (recorder && recorder.state === 'recording') {
            btnStop.click();
            await new Promise(r => setTimeout(r, 450));
        }

        const uploadedFile = uploadFallback.files[0];
        if (!uploadedFile && !recordedBlob) {
            showError('Please record a video or select a video file to upload.');
            return;
        }

        const formData = new FormData();
        const token = form.querySelector('input[name="__RequestVerificationToken"]').value;
        formData.append('__RequestVerificationToken', token);
        formData.append('title', title);
        formData.append('courseId', document.getElementById('videoCourse').value);
        formData.append('durationSeconds', elapsedSeconds);
        formData.append('notes', document.getElementById('videoNotes').value);

        if (uploadedFile) {
            formData.append('videoFile', uploadedFile, uploadedFile.name);
        } else {
            const ext = recordedBlob.type.includes('mp4') ? '.mp4' : '.webm';
            formData.append('videoFile', recordedBlob, `recording${ext}`);
        }

        if (thumbnailBlob) {
            formData.append('thumbnailFile', thumbnailBlob, 'thumb.jpg');
        }

        btnSave.disabled = true;
        btnSave.textContent = 'Uploading...';

        try {
            const resp = await fetch('/Videos/SaveRecording', { method: 'POST', body: formData });
            const rawText = await resp.text();
            let data = null;
            try { data = rawText ? JSON.parse(rawText) : null; } catch { }

            if (!resp.ok) {
                if (resp.status === 413) {
                    throw new Error('Video file exceeds the 2 GB server upload limit.');
                }
                throw new Error(data?.error || `Upload failed (HTTP ${resp.status}).`);
            }

            window.location.href = data?.redirectUrl || '/Videos';
        } catch (err) {
            showError(err.message);
            btnSave.disabled = false;
            btnSave.textContent = 'Save to Video Vault';
        }
    });
})();