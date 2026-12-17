(() => {
    let mediaRecorder = null;
    let audioChunks = [];
    let recordedAudioBlob = null;
    let cameraStream = null;
    let speechRecognition = null;
    let timerInterval = null;
    let elapsedSeconds = 0;

    // { blob, previewUrl, timestamp, caption }
    const snapshots = [];

    const timerDisplay = document.getElementById('timerDisplay');
    const statusBadge = document.getElementById('recStatusBadge');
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

    function formatTime(totalSec) {
        const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
        const s = String(totalSec % 60).padStart(2, '0');
        return `${m}:${s}`;
    }

    function showError(msg) {
        saveError.textContent = msg;
        saveError.classList.remove('d-none');
    }

    function clearError() {
        saveError.classList.add('d-none');
    }

    function renderSnapshots() {
        snapCount.textContent = snapshots.length;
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

        snapshotList.querySelectorAll('[data-remove]').forEach(btn => {
            btn.addEventListener('click', () => {
                const i = Number(btn.dataset.remove);
                URL.revokeObjectURL(snapshots[i].previewUrl);
                snapshots.splice(i, 1);
                renderSnapshots();
            });
        });

        snapshotList.querySelectorAll('[data-caption]').forEach(input => {
            input.addEventListener('input', () => {
                snapshots[Number(input.dataset.caption)].caption = input.value;
            });
        });
    }

    // Start Audio Recording + Live Web Speech API
    btnStartRec.addEventListener('click', async () => {
        clearError();
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioChunks = [];
            recordedAudioBlob = null;
            mediaRecorder = new MediaRecorder(stream);

            mediaRecorder.ondataavailable = e => {
                if (e.data.size > 0) audioChunks.push(e.data);
            };
            mediaRecorder.onstop = () => {
                recordedAudioBlob = new Blob(audioChunks, { type: 'audio/webm' });
                stream.getTracks().forEach(t => t.stop());
            };

            mediaRecorder.start(1000);
            elapsedSeconds = 0;
            timerDisplay.textContent = '00:00';
            timerInterval = setInterval(() => {
                elapsedSeconds++;
                timerDisplay.textContent = formatTime(elapsedSeconds);
            }, 1000);

            statusBadge.textContent = 'Recording';
            statusBadge.className = 'badge text-bg-danger';
            btnStartRec.disabled = true;
            btnStopRec.disabled = false;

            // Optional Web Speech API live transcript
            const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (SpeechRec) {
                speechRecognition = new SpeechRec();
                speechRecognition.continuous = true;
                speechRecognition.interimResults = false;
                speechRecognition.lang = 'en-US';
                speechRecognition.onresult = (event) => {
                    for (let i = event.resultIndex; i < event.results.length; i++) {
                        if (event.results[i].isFinal) {
                            const chunk = event.results[i][0].transcript.trim();
                            liveTranscript.value += (liveTranscript.value ? ' ' : '') + chunk;
                        }
                    }
                };
                speechRecognition.start();
            }
        } catch (err) {
            showError('Microphone unavailable. You can still upload an audio file below.');
        }
    });

    // Stop Audio Recording
    btnStopRec.addEventListener('click', () => {
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.stop();
        }
        if (speechRecognition) {
            try { speechRecognition.stop(); } catch { }
        }
        clearInterval(timerInterval);
        statusBadge.textContent = 'Recorded';
        statusBadge.className = 'badge text-bg-success';
        btnStartRec.disabled = false;
        btnStopRec.disabled = true;
    });

    // Enable Live Camera
    btnEnableCamera.addEventListener('click', async () => {
        clearError();
        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
            });
            cameraPreview.srcObject = cameraStream;
            cameraPreview.classList.remove('d-none');
            cameraPlaceholder.classList.add('d-none');
            btnSnapBoard.disabled = false;
            btnEnableCamera.textContent = 'Camera Active';
            btnEnableCamera.disabled = true;
        } catch {
            showError('Camera unavailable on this device. Use "Upload Board Image(s)" instead.');
        }
    });

    // Snap Board Frame from Live Camera
    btnSnapBoard.addEventListener('click', () => {
        if (!cameraStream) return;
        captureCanvas.width = cameraPreview.videoWidth || 1280;
        captureCanvas.height = cameraPreview.videoHeight || 720;
        captureCanvas.getContext('2d').drawImage(cameraPreview, 0, 0, captureCanvas.width, captureCanvas.height);

        captureCanvas.toBlob((blob) => {
            if (!blob) return;
            snapshots.push({
                blob,
                previewUrl: URL.createObjectURL(blob),
                timestamp: elapsedSeconds,
                caption: `Board #${snapshots.length + 1}`
            });
            renderSnapshots();
        }, 'image/jpeg', 0.85);
    });

    // Upload Fallback for Board Images
    boardUploadFallback.addEventListener('change', (e) => {
        Array.from(e.target.files || []).forEach(file => {
            snapshots.push({
                blob: file,
                previewUrl: URL.createObjectURL(file),
                timestamp: elapsedSeconds,
                caption: file.name.replace(/\.[^/.]+$/, '')
            });
        });
        boardUploadFallback.value = '';
        renderSnapshots();
    });

    // Save Entire Session via Multipart FormData
    captureForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearError();

        const title = document.getElementById('lectureTitle').value.trim();
        if (!title) {
            showError('Please enter a lecture title.');
            return;
        }

        if (mediaRecorder && mediaRecorder.state === 'recording') {
            btnStopRec.click();
            await new Promise(r => setTimeout(r, 400));
        }

        const formData = new FormData();
        const token = captureForm.querySelector('input[name="__RequestVerificationToken"]').value;
        formData.append('__RequestVerificationToken', token);
        formData.append('title', title);
        formData.append('courseId', document.getElementById('lectureCourse').value);
        formData.append('durationSeconds', elapsedSeconds);
        formData.append('notes', document.getElementById('lectureNotes').value);
        formData.append('transcriptText', liveTranscript.value);

        const uploadedAudio = audioUploadFallback.files[0];
        if (uploadedAudio) {
            formData.append('audioFile', uploadedAudio, uploadedAudio.name);
        } else if (recordedAudioBlob) {
            formData.append('audioFile', recordedAudioBlob, 'lecture.webm');
        }

        snapshots.forEach((snap, idx) => {
            const name = snap.blob.name || `snapshot_${idx + 1}.jpg`;
            formData.append('snapshotImages', snap.blob, name);
            formData.append('snapshotTimestamps', snap.timestamp);
            formData.append('snapshotCaptions', snap.caption);
        });

        btnSaveSession.disabled = true;
        btnSaveSession.textContent = 'Saving...';

        try {
            const resp = await fetch('/Lectures/SaveCapture', {
                method: 'POST',
                body: formData
            });
            const data = await resp.json();
            if (!resp.ok) {
                throw new Error(data.error || 'Failed to save lecture.');
            }
            window.location.href = data.redirectUrl;
        } catch (err) {
            showError(err.message);
            btnSaveSession.disabled = false;
            btnSaveSession.textContent = 'Save Lecture Session';
        }
    });
})();