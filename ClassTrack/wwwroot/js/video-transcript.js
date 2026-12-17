// ClassTrack Universal Transcript Engine (Videos & Lectures)
// Smart ~10s Pause-Snapped Timestamps + English & Multilingual (Tagalog / Taglish) Whisper + Live Mic + Search
(function () {
    /** @type {any} */
    const win = window;
    /** @type {any} */
    let recognition = null;
    let isListening = false;
    /** @type {Record<string, any>} */
    const whisperPipes = {};

    const MAX_DIRECT_DECODE_BYTES = 50 * 1024 * 1024; // 50 MB threshold for full-file RAM decode
    const SAMPLE_RATE = 16000;

    // Smart segmenting keeps timestamps around every 7-13s instead of 1-minute blocks
    const TARGET_SEG_SEC = 10;
    const MIN_SEG_SEC = 7;
    const MAX_SEG_SEC = 13;
    const MIN_TAIL_SEC = 3;
    const FRAME_SAMPLES = 1600; // 100 ms energy window at 16 kHz

    /** @type {Record<string, { enV3: string, enV2: string, multiV3: string, multiV2: string }>} */
    const MODEL_MAP = {
        tiny: {
            enV3: 'onnx-community/whisper-tiny.en',
            enV2: 'Xenova/whisper-tiny.en',
            multiV3: 'onnx-community/whisper-tiny',
            multiV2: 'Xenova/whisper-tiny'
        },
        base: {
            enV3: 'onnx-community/whisper-base.en',
            enV2: 'Xenova/whisper-base.en',
            multiV3: 'onnx-community/whisper-base',
            multiV2: 'Xenova/whisper-base'
        },
        small: {
            enV3: 'onnx-community/whisper-small.en',
            enV2: 'Xenova/whisper-small.en',
            multiV3: 'onnx-community/whisper-small',
            multiV2: 'Xenova/whisper-small'
        }
    };

    /** @param {number} totalSeconds */
    function formatTimestamp(totalSeconds = 0) {
        const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
        const hrs = Math.floor(safe / 3600);
        const mins = Math.floor((safe % 3600) / 60);
        const secs = safe % 60;
        if (hrs > 0) {
            return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        }
        return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    /** @param {string} ts */
    function parseTimestampToSeconds(ts = '') {
        const parts = ts.split(':').map((p) => Number(p));
        if (parts.some((n) => Number.isNaN(n))) return 0;
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        return 0;
    }

    /** @param {string} text */
    function cleanWhisperText(text = '') {
        const cleaned = text
            .replace(/\[BLANK_AUDIO\]/gi, '')
            .replace(/\(blank audio\)/gi, '')
            .replace(/\[MUSIC\]/gi, '')
            .replace(/\(music\)/gi, '')
            .replace(/\(upbeat music\)/gi, '')
            .replace(/\(soft music\)/gi, '')
            .replace(/♪+/g, '')
            .replace(/\s+/g, ' ')
            .trim();

        // Drop lines containing no letters or digits (pure symbols/noise)
        if (!/[a-zA-Z0-9\u00C0-\u024F]/.test(cleaned)) return '';
        return cleaned;
    }

    /** @param {string} lang */
    function getLangDisplayName(lang = 'en') {
        if (lang === 'tl') return 'Tagalog';
        if (lang === 'auto') return 'Multilingual';
        return 'English';
    }

    /**
     * @param {boolean} isEnglishOnly
     * @param {string} lang
     * @param {boolean} useTimestamps
     * @param {string} langValue
     */
    function buildWhisperOptions(isEnglishOnly = true, lang = 'en', useTimestamps = true, langValue = 'tagalog') {
        /** @type {Record<string, any>} */
        const opts = {};
        if (useTimestamps) {
            opts.return_timestamps = true;
        }
        if (!isEnglishOnly) {
            opts.task = 'transcribe';
            if (lang === 'tl' && langValue) {
                opts.language = langValue;
            }
        }
        return opts;
    }

    /**
     * @param {HTMLElement | null} statusEl
     * @param {string} tier
     * @param {string} lang
     */
    async function loadWhisperPipeline(statusEl = null, tier = 'base', lang = 'en') {
        const key = MODEL_MAP[tier] ? tier : 'base';
        const isEnglishOnly = lang === 'en';
        const cacheKey = `${key}:${isEnglishOnly ? 'en' : 'multi'}`;
        if (whisperPipes[cacheKey]) return whisperPipes[cacheKey];

        const cfg = MODEL_MAP[key];
        const modelV3 = isEnglishOnly ? cfg.enV3 : cfg.multiV3;
        const modelV2 = isEnglishOnly ? cfg.enV2 : cfg.multiV2;
        const modeLabel = isEnglishOnly ? 'English' : 'Multilingual';

        const sources = [
            {
                url: 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0',
                model: modelV3,
                opts: {
                    dtype: {
                        encoder_model: 'fp32',
                        decoder_model_merged: 'q8'
                    },
                    device: 'wasm'
                }
            },
            {
                url: 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0',
                model: modelV3,
                opts: {
                    dtype: 'q8',
                    device: 'wasm'
                }
            },
            {
                url: 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2',
                model: modelV2,
                opts: { quantized: true }
            }
        ];

        /** @type {unknown} */
        let lastErr = null;
        for (const src of sources) {
            try {
                if (statusEl) {
                    statusEl.textContent = `Loading Whisper ${key.toUpperCase()} (${modeLabel}) — cached after first download...`;
                }
                const mod = await import(src.url);
                if (mod.env) {
                    mod.env.allowLocalModels = false;
                    mod.env.useBrowserCache = true;
                }
                whisperPipes[cacheKey] = await mod.pipeline('automatic-speech-recognition', src.model, {
                    ...src.opts,
                    /** @param {any} prog */
                    progress_callback: (prog) => {
                        if (statusEl && prog && typeof prog.progress === 'number') {
                            statusEl.textContent = `Downloading Whisper ${key.toUpperCase()} (${modeLabel})... ${Math.round(prog.progress)}%`;
                        }
                    }
                });
                return whisperPipes[cacheKey];
            } catch (err) {
                lastErr = err;
                console.warn('Whisper source fallback:', src.url, err);
            }
        }
        throw lastErr || new Error('Could not initialize Whisper AI.');
    }

    // 1. LIVE MICROPHONE TRANSCRIPTION (en-US / fil-PH / en-PH) WITH ~6s TIMESTAMPS
    /**
     * @param {HTMLTextAreaElement | null} textareaEl
     * @param {HTMLElement | null} statusEl
     * @param {(() => number) | null} getElapsedSeconds
     * @param {string} lang
     * @returns {boolean}
     */
    function startLive(textareaEl = null, statusEl = null, getElapsedSeconds = null, lang = 'en') {
        if (!textareaEl) return false;

        const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
        if (!SpeechRec) {
            if (statusEl) statusEl.textContent = 'Live transcription requires Chrome, Edge, or Brave.';
            return false;
        }

        if (isListening) return true;
        isListening = true;

        const startedAtMs = Date.now();
        let lastStampedSec = -999;

        function currentSec() {
            if (typeof getElapsedSeconds === 'function') {
                return Math.max(0, Math.floor(getElapsedSeconds()));
            }
            return Math.floor((Date.now() - startedAtMs) / 1000);
        }

        const speechLang = lang === 'tl' ? 'fil-PH' : (lang === 'auto' ? 'en-PH' : 'en-US');

        recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = speechLang;

        let committedText = textareaEl.value ? textareaEl.value.trimEnd() : '';

        /** @param {any} event */
        recognition.onresult = (event) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const chunk = (event.results[i][0].transcript || '').trim();
                if (!chunk) continue;

                if (event.results[i].isFinal) {
                    const sec = currentSec();
                    if (sec - lastStampedSec >= 6 || !committedText) {
                        const prefix = committedText ? '\n' : '';
                        committedText += `${prefix}[${formatTimestamp(sec)}] ${chunk}`;
                        lastStampedSec = sec;
                    } else {
                        committedText += ` ${chunk}`;
                    }
                } else {
                    interim += (interim ? ' ' : '') + chunk;
                }
            }

            if (interim) {
                const sep = committedText ? ' ' : `[${formatTimestamp(currentSec())}] `;
                textareaEl.value = `${committedText}${sep}${interim}`.trim();
            } else {
                textareaEl.value = committedText.trim();
            }
            textareaEl.scrollTop = textareaEl.scrollHeight;
        };

        /** @param {any} e */
        recognition.onerror = (e) => {
            if (e.error !== 'no-speech' && e.error !== 'aborted' && statusEl) {
                statusEl.textContent = 'Speech recognition notice: ' + e.error;
            }
        };

        recognition.onend = () => {
            if (isListening && recognition) {
                try { recognition.start(); } catch { }
            }
        };

        try {
            recognition.start();
            if (statusEl) {
                statusEl.textContent = `Listening (${speechLang}) — live timestamped transcription active.`;
            }
            return true;
        } catch {
            isListening = false;
            return false;
        }
    }

    /** @param {HTMLElement | null} statusEl */
    function stopLive(statusEl = null) {
        isListening = false;
        if (recognition) {
            try { recognition.stop(); } catch { }
            recognition = null;
        }
        if (statusEl) statusEl.textContent = 'Live transcription stopped.';
    }

    // 2. IMPORT .TXT / .SRT / .VTT (PRESERVES [MM:SS] TIMESTAMPS)
    /**
     * @param {File | null} file
     * @param {HTMLTextAreaElement | null} textareaEl
     * @param {HTMLElement | null} statusEl
     */
    async function importSubtitleFile(file = null, textareaEl = null, statusEl = null) {
        if (!file || !textareaEl) return;
        const raw = await file.text();
        const isSubtitle = /\.(srt|vtt)$/i.test(file.name) || /-->/.test(raw);

        if (!isSubtitle) {
            textareaEl.value = raw.trim();
            if (statusEl) statusEl.textContent = `Imported transcript from ${file.name}.`;
            return;
        }

        const blocks = raw.replace(/\r\n/g, '\n').split(/\n{2,}/);
        /** @type {string[]} */
        const lines = [];

        for (const block of blocks) {
            const blockLines = block.split('\n').map((l) => l.trim()).filter(Boolean);
            if (!blockLines.length || blockLines[0].startsWith('WEBVTT')) continue;

            const timeLineIdx = blockLines.findIndex((l) => l.includes('-->'));
            if (timeLineIdx === -1) continue;

            const startRaw = blockLines[timeLineIdx].split('-->')[0].trim().replace(',', '.');
            const match = startRaw.match(/(?:(\d{1,2}):)?(\d{1,2}):(\d{2})/);
            let stamp = '[00:00]';
            if (match) {
                const hrs = Number(match[1] || 0);
                const mins = Number(match[2] || 0);
                const secs = Number(match[3] || 0);
                stamp = `[${formatTimestamp(hrs * 3600 + mins * 60 + secs)}]`;
            }

            const text = blockLines
                .slice(timeLineIdx + 1)
                .join(' ')
                .replace(/<[^>]+>/g, '')
                .trim();

            if (text) lines.push(`${stamp} ${text}`);
        }

        textareaEl.value = lines.length ? lines.join('\n') : raw.trim();
        if (statusEl) statusEl.textContent = `Imported timestamped transcript from ${file.name}.`;
    }

    // 3. VOCAL-CLARITY AUDIO PRE-PROCESSING & PAUSE-SNAPPED ~10s SEGMENTING
    /** @param {Float32Array} samples */
    function normalizeAudio(samples) {
        let peak = 0;
        for (let i = 0; i < samples.length; i++) {
            const abs = Math.abs(samples[i]);
            if (abs > peak) peak = abs;
        }
        if (peak > 0.001) {
            const gain = 0.92 / peak;
            for (let i = 0; i < samples.length; i++) {
                samples[i] = Math.max(-1, Math.min(1, samples[i] * gain));
            }
        }
        return samples;
    }

    /**
     * @param {Float32Array} buffer
     * @param {number} inputRate
     */
    function downsampleTo16k(buffer, inputRate = 48000) {
        if (inputRate === SAMPLE_RATE) return normalizeAudio(buffer);
        const ratio = inputRate / SAMPLE_RATE;
        const newLength = Math.max(1, Math.floor(buffer.length / ratio));
        const result = new Float32Array(newLength);
        for (let i = 0; i < newLength; i++) {
            const start = Math.floor(i * ratio);
            const end = Math.min(Math.floor((i + 1) * ratio), buffer.length);
            let sum = 0;
            let count = 0;
            for (let j = start; j < end; j++) {
                sum += buffer[j];
                count++;
            }
            result[i] = count > 0 ? sum / count : 0;
        }
        return normalizeAudio(result);
    }

    /** @param {ArrayBuffer} arrayBuffer */
    async function extractMono16kAudio(arrayBuffer) {
        const AudioCtx = win.AudioContext || win.webkitAudioContext;
        const audioCtx = new AudioCtx();
        const decoded = await audioCtx.decodeAudioData(arrayBuffer);
        await audioCtx.close();

        const length = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));
        const offlineCtx = new OfflineAudioContext(1, length, SAMPLE_RATE);

        const source = offlineCtx.createBufferSource();
        source.buffer = decoded;

        const highPass = offlineCtx.createBiquadFilter();
        highPass.type = 'highpass';
        highPass.frequency.value = 85;
        highPass.Q.value = 0.7;

        const voiceBoost = offlineCtx.createBiquadFilter();
        voiceBoost.type = 'peaking';
        voiceBoost.frequency.value = 2500;
        voiceBoost.Q.value = 1.0;
        voiceBoost.gain.value = 3.5;

        source.connect(highPass);
        highPass.connect(voiceBoost);
        voiceBoost.connect(offlineCtx.destination);
        source.start(0);

        const rendered = await offlineCtx.startRendering();
        return normalizeAudio(rendered.getChannelData(0));
    }

    /**
     * Splits 16 kHz audio into ~7-13s segments anchored to quiet pauses so words stay intact
     * and timestamps stay crisp even if Whisper falls back to plain mode.
     * @param {Float32Array} samples
     * @returns {Array<{ startSample: number, endSample: number, startSec: number, endSec: number }>}
     */
    function splitAudioIntoSmartSegments(samples) {
        /** @type {Array<{ startSample: number, endSample: number, startSec: number, endSec: number }>} */
        const segments = [];
        const total = samples.length;
        const minSamples = MIN_SEG_SEC * SAMPLE_RATE;
        const maxSamples = MAX_SEG_SEC * SAMPLE_RATE;
        const targetSamples = TARGET_SEG_SEC * SAMPLE_RATE;
        const minTailSamples = MIN_TAIL_SEC * SAMPLE_RATE;

        let cursor = 0;
        while (cursor < total) {
            if (total - cursor <= maxSamples) {
                segments.push({
                    startSample: cursor,
                    endSample: total,
                    startSec: cursor / SAMPLE_RATE,
                    endSec: total / SAMPLE_RATE
                });
                break;
            }

            const searchStart = cursor + minSamples;
            const searchEnd = Math.min(cursor + maxSamples, total - minTailSamples);
            let bestCut = Math.min(cursor + targetSamples, total);
            let bestScore = Infinity;

            for (let pos = searchStart; pos + FRAME_SAMPLES <= searchEnd; pos += FRAME_SAMPLES) {
                let energy = 0;
                for (let j = pos; j < pos + FRAME_SAMPLES; j += 4) {
                    energy += samples[j] * samples[j];
                }
                // Slight bias toward the 10s target when pauses are equally quiet
                const distPenalty = Math.abs(pos - (cursor + targetSamples)) / maxSamples * 0.0002;
                const score = (energy / (FRAME_SAMPLES / 4)) + distPenalty;
                if (score < bestScore) {
                    bestScore = score;
                    bestCut = pos + Math.floor(FRAME_SAMPLES / 2);
                }
            }

            if (total - bestCut < minTailSamples) {
                bestCut = total;
            }

            segments.push({
                startSample: cursor,
                endSample: bestCut,
                startSec: cursor / SAMPLE_RATE,
                endSec: bestCut / SAMPLE_RATE
            });
            cursor = bestCut;
        }

        return segments;
    }

    /**
     * @param {any} pipe
     * @param {Float32Array} slice
     * @param {boolean} isEnglishOnly
     * @param {string} lang
     * @param {boolean} useTimestamps
     */
    async function runWhisperWithLangFallback(pipe, slice, isEnglishOnly = true, lang = 'en', useTimestamps = true) {
        if (isEnglishOnly || lang !== 'tl') {
            return await pipe(slice, buildWhisperOptions(isEnglishOnly, lang, useTimestamps, ''));
        }

        // Tagalog code compatibility across Transformers.js v2/v3 builds
        for (const code of ['tagalog', 'tl', '']) {
            try {
                return await pipe(slice, buildWhisperOptions(false, code ? 'tl' : 'auto', useTimestamps, code));
            } catch (err) {
                console.warn(`Tagalog option "${code || 'auto'}" failed, retrying:`, err);
            }
        }
        return null;
    }

    /**
     * @param {any} pipe
     * @param {Float32Array} slice
     * @param {number} offsetSec
     * @param {number} segEndSec
     * @param {string} lang
     * @returns {Promise<Array<{ sec: number, text: string }>>}
     */
    async function transcribeSegment(pipe, slice, offsetSec = 0, segEndSec = 0, lang = 'en') {
        let energy = 0;
        for (let i = 0; i < slice.length; i += 8) {
            energy += slice[i] * slice[i];
        }
        const rms = Math.sqrt(energy / Math.max(1, slice.length / 8));
        if (rms < 0.0005) return [];

        const isEnglishOnly = lang === 'en';
        const maxLocalSec = Math.max(0, segEndSec > offsetSec ? segEndSec - offsetSec - 0.1 : slice.length / SAMPLE_RATE);

        /** @type {Array<{ sec: number, text: string }>} */
        const entries = [];

        // Pass 1: Native single-pass timestamps on our short (~10s) segment (no chunk_length_s conflict)
        try {
            const out = await runWhisperWithLangFallback(pipe, slice, isEnglishOnly, lang, true);
            if (out && Array.isArray(out.chunks) && out.chunks.length > 0) {
                for (const ch of out.chunks) {
                    const cleaned = cleanWhisperText(ch?.text || '');
                    if (!cleaned) continue;
                    const rawLocal = Array.isArray(ch.timestamp) && typeof ch.timestamp[0] === 'number'
                        ? ch.timestamp[0]
                        : 0;
                    const clampedLocal = Math.max(0, Math.min(maxLocalSec, rawLocal));
                    const absSec = Math.floor(offsetSec + clampedLocal);

                    // Merge adjacent sub-chunks less than 3s apart for cleaner readable lines
                    const prev = entries[entries.length - 1];
                    if (prev && absSec - prev.sec < 3) {
                        prev.text = `${prev.text} ${cleaned}`;
                    } else {
                        entries.push({ sec: absSec, text: cleaned });
                    }
                }
            } else {
                const plain = cleanWhisperText(out?.text || '');
                if (plain) entries.push({ sec: Math.floor(offsetSec), text: plain });
            }
        } catch (err) {
            console.warn('Timestamped segment failed, retrying plain mode:', err);
        }

        // Pass 2: Plain fallback stamped at segment start (~7-13s accuracy guaranteed)
        if (entries.length === 0) {
            try {
                const fallbackOut = await runWhisperWithLangFallback(pipe, slice, isEnglishOnly, lang, false);
                const plain = cleanWhisperText(fallbackOut?.text || '');
                if (plain) entries.push({ sec: Math.floor(offsetSec), text: plain });
            } catch (err) {
                console.warn('Fallback segment failed:', err);
            }
        }

        return entries;
    }

    // 4. FULL-FILE TRANSCRIPTION WITH ~10s SMART TIMESTAMPS & MULTILINGUAL SUPPORT (FILES <= 50 MB)
    /**
     * @param {File | string | null} fileOrUrl
     * @param {HTMLTextAreaElement | null} textareaEl
     * @param {HTMLElement | null} statusEl
     * @param {HTMLButtonElement | null} buttonEl
     * @param {(() => void) | null} onProgressRender
     * @param {string} modelTier
     * @param {string} lang
     * @returns {Promise<{ ok: boolean, tooLarge?: boolean }>}
     */
    async function transcribeMediaSource(
        fileOrUrl = null,
        textareaEl = null,
        statusEl = null,
        buttonEl = null,
        onProgressRender = null,
        modelTier = 'base',
        lang = 'en'
    ) {
        if (!fileOrUrl || !textareaEl) return { ok: false };

        try {
            if (buttonEl) buttonEl.disabled = true;

            let fileSize = 0;
            if (typeof fileOrUrl === 'string') {
                try {
                    const headRes = await fetch(fileOrUrl, { method: 'HEAD' });
                    fileSize = Number(headRes.headers.get('content-length') || 0);
                } catch { }
            } else {
                fileSize = fileOrUrl.size;
            }

            if (fileSize > MAX_DIRECT_DECODE_BYTES) {
                if (statusEl) {
                    const mb = Math.round(fileSize / (1024 * 1024));
                    statusEl.textContent = `Large file (${mb} MB) — save first and use Stream Auto-Transcribe on the player, or import an .srt/.txt file.`;
                }
                return { ok: false, tooLarge: true };
            }

            if (statusEl) statusEl.textContent = 'Enhancing vocals & extracting audio track...';

            /** @type {ArrayBuffer} */
            let arrayBuffer;
            if (typeof fileOrUrl === 'string') {
                const res = await fetch(fileOrUrl);
                if (!res.ok) throw new Error('Could not fetch media file.');
                arrayBuffer = await res.arrayBuffer();
            } else {
                arrayBuffer = await fileOrUrl.arrayBuffer();
            }

            const audio16k = await extractMono16kAudio(arrayBuffer);
            const pipe = await loadWhisperPipeline(statusEl, modelTier, lang);

            const totalSeconds = Math.ceil(audio16k.length / SAMPLE_RATE);
            const segments = splitAudioIntoSmartSegments(audio16k);
            const langLabel = getLangDisplayName(lang);
            /** @type {string[]} */
            const allLines = [];

            for (let i = 0; i < segments.length; i++) {
                const seg = segments[i];
                const slice = audio16k.subarray(seg.startSample, seg.endSample);

                if (statusEl) {
                    statusEl.textContent = `Transcribing (${langLabel} • ${modelTier}) ${formatTimestamp(seg.startSec)} / ${formatTimestamp(totalSeconds)}...`;
                }

                await new Promise((r) => setTimeout(r, 15));

                const entries = await transcribeSegment(pipe, slice, seg.startSec, seg.endSec, lang);
                if (entries.length > 0) {
                    for (const entry of entries) {
                        allLines.push(`[${formatTimestamp(entry.sec)}] ${entry.text}`);
                    }
                    textareaEl.value = allLines.join('\n');
                    textareaEl.scrollTop = textareaEl.scrollHeight;
                    if (typeof onProgressRender === 'function') onProgressRender();
                }
            }

            const formatted = allLines.join('\n').trim();
            if (formatted) {
                textareaEl.value = formatted;
                if (statusEl) {
                    statusEl.textContent = `Transcription complete (${langLabel} • ${modelTier.toUpperCase()} model).`;
                }
                return { ok: true };
            }

            if (statusEl) {
                statusEl.textContent = 'No spoken words detected (try Small / Tagalog / Multilingual or check audio clarity).';
            }
            return { ok: false };
        } catch (err) {
            console.error(err);
            if (statusEl) {
                statusEl.textContent = 'Direct decode failed (file may be too large or unsupported). Use Stream-Transcribe on the player or import .srt/.txt.';
            }
            return { ok: false, tooLarge: true };
        } finally {
            if (buttonEl) buttonEl.disabled = false;
        }
    }

    // 5. LONG-VIDEO / STREAMING TRANSCRIBER (10s CHUNKS, SUPPORTS ENGLISH & MULTILINGUAL)
    /**
     * @param {HTMLMediaElement} mediaEl
     * @param {HTMLTextAreaElement} textareaEl
     * @param {HTMLElement | null} statusEl
     * @param {() => Promise<void>} onChunkSaved
     * @param {() => string} getModelTier
     * @param {() => string} getLang
     */
    function createStreamTranscriber(
        mediaEl,
        textareaEl,
        statusEl = null,
        onChunkSaved = async () => { },
        getModelTier = () => 'base',
        getLang = () => 'en'
    ) {
        let active = false;
        let busy = false;
        /** @type {Float32Array[]} */
        let pcmChunks = [];
        let collectedSamples = 0;
        let chunkStartSec = 0;
        let sampleRate = 48000;
        /** @type {ScriptProcessorNode | null} */
        let processor = null;
        /** @type {GainNode | null} */
        let silentGain = null;

        async function flushBuffer() {
            if (busy || pcmChunks.length === 0) return;
            busy = true;

            const captured = pcmChunks;
            const totalLen = collectedSamples;
            const startSec = chunkStartSec;
            const endSec = mediaEl.currentTime || startSec + 10;
            pcmChunks = [];
            collectedSamples = 0;
            chunkStartSec = endSec;

            try {
                const merged = new Float32Array(totalLen);
                let offset = 0;
                for (const c of captured) {
                    merged.set(c, offset);
                    offset += c.length;
                }

                const lang = getLang();
                const audio16k = downsampleTo16k(merged, sampleRate);
                const pipe = await loadWhisperPipeline(statusEl, getModelTier(), lang);
                const entries = await transcribeSegment(pipe, audio16k, startSec, endSec, lang);

                if (entries.length > 0) {
                    const block = entries.map((e) => `[${formatTimestamp(e.sec)}] ${e.text}`).join('\n');
                    textareaEl.value = textareaEl.value.trim()
                        ? `${textareaEl.value.trimEnd()}\n${block}`
                        : block;
                    await onChunkSaved();
                }
            } catch (err) {
                console.error('Stream chunk error:', err);
            } finally {
                busy = false;
            }
        }

        async function start() {
            if (active) return;
            const lang = getLang();
            await loadWhisperPipeline(statusEl, getModelTier(), lang);

            /** @type {any} */
            const m = mediaEl;
            const AudioCtx = win.AudioContext || win.webkitAudioContext;

            if (!m._ctAudioCtx) {
                m._ctAudioCtx = new AudioCtx();
                m._ctMediaSource = m._ctAudioCtx.createMediaElementSource(mediaEl);
                m._ctMediaSource.connect(m._ctAudioCtx.destination);
            }

            /** @type {AudioContext} */
            const audioCtx = m._ctAudioCtx;
            if (audioCtx.state === 'suspended') {
                await audioCtx.resume();
            }

            sampleRate = audioCtx.sampleRate;
            pcmChunks = [];
            collectedSamples = 0;
            chunkStartSec = mediaEl.currentTime || 0;
            active = true;

            processor = audioCtx.createScriptProcessor(4096, 1, 1);
            silentGain = audioCtx.createGain();
            silentGain.gain.value = 0;

            const sliceLimitSamples = sampleRate * 10; // Update roughly every 10 seconds

            processor.onaudioprocess = (evt) => {
                if (!active || mediaEl.paused) return;
                const input = evt.inputBuffer.getChannelData(0);
                pcmChunks.push(new Float32Array(input));
                collectedSamples += input.length;

                if (collectedSamples >= sliceLimitSamples && !busy) {
                    flushBuffer();
                }
            };

            m._ctMediaSource.connect(processor);
            processor.connect(silentGain);
            silentGain.connect(audioCtx.destination);

            if (mediaEl.paused) {
                await mediaEl.play().catch(() => { });
            }

            if (statusEl) {
                statusEl.textContent = `Stream-transcribing (${getLangDisplayName(lang)}) from [${formatTimestamp(chunkStartSec)}] (updates every ~10s)...`;
            }
        }

        async function stop() {
            if (!active) return;
            active = false;
            try {
                processor?.disconnect();
                silentGain?.disconnect();
            } catch { }
            processor = null;
            silentGain = null;
            await flushBuffer();
            if (statusEl) statusEl.textContent = 'Stream transcription stopped and saved.';
        }

        return {
            start,
            stop,
            isActive: () => active
        };
    }

    // 6. CLICKABLE TIMESTAMP RENDERING + KEYWORD SEARCH HIGHLIGHTING
    /**
     * @param {HTMLInputElement | null} searchInput
     * @param {HTMLElement | null} displayEl
     * @param {() => string} rawTextGetter
     * @param {HTMLElement | null} countEl
     * @param {HTMLButtonElement | null} prevBtn
     * @param {HTMLButtonElement | null} nextBtn
     * @param {HTMLMediaElement | null} mediaEl
     */
    function initTranscriptSearch(
        searchInput = null,
        displayEl = null,
        rawTextGetter = () => '',
        countEl = null,
        prevBtn = null,
        nextBtn = null,
        mediaEl = null
    ) {
        /** @type {HTMLElement[]} */
        let matches = [];
        let activeIndex = -1;

        /** @param {string} str */
        function escapeHtml(str = '') {
            return str
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        /** @param {string} str */
        function escapeRegex(str = '') {
            return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        }

        /** @param {number} idx */
        function focusMatch(idx = 0) {
            if (!matches.length) return;
            matches.forEach((m) => m.classList.remove('ct-mark-active'));
            activeIndex = (idx + matches.length) % matches.length;
            const target = matches[activeIndex];
            target.classList.add('ct-mark-active');
            target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            if (countEl) countEl.textContent = `${activeIndex + 1} / ${matches.length}`;
        }

        function render() {
            if (!displayEl) return;
            const text = rawTextGetter() || '';
            const q = (searchInput?.value || '').trim();

            if (!text) {
                displayEl.innerHTML = '<span class="text-muted">No transcript yet. Pick a language and click Auto-Transcribe, Import, or Edit.</span>';
                if (countEl) countEl.textContent = '';
                matches = [];
                return;
            }

            const tokenRegex = /(\[\d{1,2}:\d{2}(?::\d{2})?\])/g;
            const searchRegex = q ? new RegExp(`(${escapeRegex(q)})`, 'gi') : null;
            const parts = text.split(tokenRegex);

            const html = parts.map((part) => {
                if (/^\[\d{1,2}:\d{2}(?::\d{2})?\]$/.test(part)) {
                    const inner = part.slice(1, -1);
                    const sec = parseTimestampToSeconds(inner);
                    return `<button type="button" class="ct-ts-pill" data-seek="${sec}" title="Jump to ${inner}">${inner}</button>`;
                }
                let safe = escapeHtml(part);
                if (searchRegex) {
                    safe = safe.replace(searchRegex, '<mark class="ct-mark">$1</mark>');
                }
                return safe.replace(/\n/g, '<br>');
            }).join('');

            displayEl.innerHTML = html;

            matches = Array.from(displayEl.querySelectorAll('mark.ct-mark')).filter(
                (el) => el instanceof HTMLElement
            );

            if (q && matches.length > 0) {
                focusMatch(0);
            } else if (q) {
                if (countEl) countEl.textContent = '0 matches';
            } else if (countEl) {
                countEl.textContent = '';
            }
        }

        displayEl?.addEventListener('click', (e) => {
            const target = e.target;
            if (!(target instanceof HTMLElement)) return;
            const pill = target.closest('.ct-ts-pill');
            if (!(pill instanceof HTMLElement)) return;
            const sec = Number(pill.dataset.seek);
            if (!Number.isNaN(sec) && mediaEl) {
                mediaEl.currentTime = sec;
                mediaEl.dispatchEvent(new Event('timeupdate'));
                mediaEl.play().catch(() => { });
            }
        });

        searchInput?.addEventListener('input', render);
        prevBtn?.addEventListener('click', () => focusMatch(activeIndex - 1));
        nextBtn?.addEventListener('click', () => focusMatch(activeIndex + 1));

        render();
        return { refresh: render };
    }

    // 7. AUTO-INITIALIZE EVERY _TranscriptPanel (BOTH /Videos/Watch AND /Lectures/Player) + Capture.cshtml
    function initAllPanels() {
        const watchRoot = document.getElementById('videoWatchRoot');
        const videoPlayer = document.getElementById('vaultVideoPlayer');
        if (watchRoot && videoPlayer instanceof HTMLVideoElement) {
            const defaultSpeed = Number(watchRoot.dataset.defaultSpeed) || 1.0;

            /** @param {number} speed */
            function applySpeed(speed = 1.0) {
                if (videoPlayer instanceof HTMLVideoElement) {
                    videoPlayer.playbackRate = speed;
                }
                document.querySelectorAll('.ct-speed-btn').forEach((btn) => {
                    if (!(btn instanceof HTMLButtonElement)) return;
                    const isMatch = Number(btn.dataset.speed) === speed;
                    btn.classList.toggle('ct-btn-accent', isMatch);
                    btn.classList.toggle('ct-btn-ghost', !isMatch);
                });
            }

            document.querySelectorAll('.ct-speed-btn').forEach((btn) => {
                if (!(btn instanceof HTMLButtonElement)) return;
                btn.addEventListener('click', () => applySpeed(Number(btn.dataset.speed) || 1.0));
            });
            applySpeed(defaultSpeed);
        }

        document.querySelectorAll('.ct-transcript-panel').forEach((panel) => {
            if (!(panel instanceof HTMLElement)) return;

            const recordId = panel.dataset.recordId || '';
            const mediaSrc = panel.dataset.mediaSrc || '';
            const mediaSelector = panel.dataset.mediaSelector || 'video, audio';
            const updateUrl = panel.dataset.updateUrl || '';

            const mediaCandidate = document.querySelector(mediaSelector);
            const mediaEl = mediaCandidate instanceof HTMLMediaElement ? mediaCandidate : null;

            const displayEl = panel.querySelector('.ct-transcript-display');
            const editorWrap = panel.querySelector('.ct-transcript-editor-wrap');
            const rawEditor = panel.querySelector('.ct-transcript-editor');
            const searchEl = panel.querySelector('.ct-transcript-search');
            const countEl = panel.querySelector('.ct-match-count');
            const autoStatus = panel.querySelector('.ct-auto-status');
            const saveStatus = panel.querySelector('.ct-save-status');
            const autoBtn = panel.querySelector('.ct-btn-auto-transcribe');
            const modelSelect = panel.querySelector('.ct-model-select');
            const langSelect = panel.querySelector('.ct-lang-select');
            const importInput = panel.querySelector('.ct-input-sub-import');
            const prevBtn = panel.querySelector('.ct-match-prev');
            const nextBtn = panel.querySelector('.ct-match-next');

            if (!(rawEditor instanceof HTMLTextAreaElement)) return;
            const editor = rawEditor;
            const statusNode = autoStatus instanceof HTMLElement ? autoStatus : null;
            const saveNode = saveStatus instanceof HTMLElement ? saveStatus : null;

            function getTier() {
                return modelSelect instanceof HTMLSelectElement ? modelSelect.value : 'base';
            }

            function getLang() {
                return langSelect instanceof HTMLSelectElement ? langSelect.value : 'en';
            }

            const searcher = initTranscriptSearch(
                searchEl instanceof HTMLInputElement ? searchEl : null,
                displayEl instanceof HTMLElement ? displayEl : null,
                () => editor.value,
                countEl instanceof HTMLElement ? countEl : null,
                prevBtn instanceof HTMLButtonElement ? prevBtn : null,
                nextBtn instanceof HTMLButtonElement ? nextBtn : null,
                mediaEl
            );

            async function saveTranscript() {
                if (!updateUrl) return;
                const tokenEl = panel.querySelector('.ct-token-form input[name="__RequestVerificationToken"]');
                const token = tokenEl instanceof HTMLInputElement ? tokenEl.value : '';

                const body = new URLSearchParams({
                    __RequestVerificationToken: token,
                    id: recordId,
                    transcriptText: editor.value
                });

                const res = await fetch(updateUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: body.toString()
                });

                if (res.ok) {
                    if (saveNode) saveNode.textContent = 'Saved.';
                    if (statusNode && !streamHelper?.isActive()) {
                        statusNode.textContent = 'Transcript saved to database.';
                    }
                    editorWrap?.classList.add('d-none');
                    displayEl?.classList.remove('d-none');
                    searcher.refresh();
                } else if (saveNode) {
                    saveNode.textContent = 'Could not save transcript.';
                }
            }

            const streamHelper = mediaEl
                ? createStreamTranscriber(
                    mediaEl,
                    editor,
                    statusNode,
                    async () => {
                        searcher.refresh();
                        await saveTranscript();
                    },
                    getTier,
                    getLang
                )
                : null;

            panel.querySelector('.ct-btn-edit-transcript')?.addEventListener('click', () => {
                displayEl?.classList.add('d-none');
                editorWrap?.classList.remove('d-none');
            });

            panel.querySelector('.ct-btn-cancel-transcript')?.addEventListener('click', () => {
                editorWrap?.classList.add('d-none');
                displayEl?.classList.remove('d-none');
            });

            panel.querySelector('.ct-btn-insert-ts')?.addEventListener('click', () => {
                const sec = mediaEl ? mediaEl.currentTime : 0;
                const tag = `[${formatTimestamp(sec)}] `;
                const pos = editor.selectionStart ?? editor.value.length;
                editor.value = editor.value.slice(0, pos) + tag + editor.value.slice(pos);
                editor.focus();
            });

            panel.querySelector('.ct-btn-save-transcript')?.addEventListener('click', saveTranscript);

            importInput?.addEventListener('change', async () => {
                if (!(importInput instanceof HTMLInputElement)) return;
                const file = importInput.files?.[0] || null;
                if (!file) return;
                await importSubtitleFile(file, editor, statusNode);
                await saveTranscript();
            });

            autoBtn?.addEventListener('click', async () => {
                if (!(autoBtn instanceof HTMLButtonElement)) return;

                if (streamHelper?.isActive()) {
                    await streamHelper.stop();
                    autoBtn.textContent = 'Auto-Transcribe';
                    autoBtn.classList.remove('btn-danger');
                    autoBtn.classList.add('btn-outline-primary');
                    return;
                }

                let useStream = false;
                if (mediaSrc) {
                    try {
                        const head = await fetch(mediaSrc, { method: 'HEAD' });
                        const bytes = Number(head.headers.get('content-length') || 0);
                        if (bytes > MAX_DIRECT_DECODE_BYTES) useStream = true;
                    } catch { }
                }

                if (!useStream && mediaSrc) {
                    const result = await transcribeMediaSource(
                        mediaSrc,
                        editor,
                        statusNode,
                        autoBtn,
                        () => searcher.refresh(),
                        getTier(),
                        getLang()
                    );
                    if (result.ok) {
                        await saveTranscript();
                        return;
                    }
                    if (!result.tooLarge) return;
                    useStream = true;
                }

                if (useStream && streamHelper) {
                    autoBtn.textContent = 'Stop Transcribing';
                    autoBtn.classList.remove('btn-outline-primary');
                    autoBtn.classList.add('btn-danger');
                    try {
                        await streamHelper.start();
                    } catch (err) {
                        console.error(err);
                        autoBtn.textContent = 'Auto-Transcribe';
                        autoBtn.classList.remove('btn-danger');
                        autoBtn.classList.add('btn-outline-primary');
                        if (statusNode) statusNode.textContent = 'Could not start stream transcription.';
                    }
                }
            });
        });

        // Wire /Lectures/Capture uploaded-audio transcription, subtitle import & timer stamp
        const lecAutoBtn = document.getElementById('btnLectureAutoTranscribe');
        const lecSubInput = document.getElementById('lectureSubtitleImport');
        const lecInsertTsBtn = document.getElementById('btnLectureInsertTs');
        const lecStatusEl = document.getElementById('lectureTranscriptStatus');
        const lecTranscriptEl = document.getElementById('liveTranscript');
        const lecAudioInput = document.getElementById('audioUploadFallback');
        const lecTimerEl = document.getElementById('timerDisplay');
        const lecLangSelect = document.getElementById('lectureTranscriptLang');
        const lecModelSelect = document.getElementById('lectureTranscriptModel');

        if (lecAutoBtn instanceof HTMLButtonElement && lecTranscriptEl instanceof HTMLTextAreaElement) {
            lecAutoBtn.addEventListener('click', () => {
                const file = lecAudioInput instanceof HTMLInputElement ? lecAudioInput.files?.[0] || null : null;
                if (!file) {
                    if (lecStatusEl) lecStatusEl.textContent = 'Select an audio file under "Or upload an existing audio file" first.';
                    return;
                }
                const modelTier = lecModelSelect instanceof HTMLSelectElement ? lecModelSelect.value : 'base';
                const lang = lecLangSelect instanceof HTMLSelectElement ? lecLangSelect.value : 'en';
                transcribeMediaSource(file, lecTranscriptEl, lecStatusEl, lecAutoBtn, null, modelTier, lang);
            });
        }

        if (lecSubInput instanceof HTMLInputElement && lecTranscriptEl instanceof HTMLTextAreaElement) {
            lecSubInput.addEventListener('change', () => {
                const file = lecSubInput.files?.[0] || null;
                if (file) importSubtitleFile(file, lecTranscriptEl, lecStatusEl);
            });
        }

        if (lecInsertTsBtn instanceof HTMLButtonElement && lecTranscriptEl instanceof HTMLTextAreaElement) {
            lecInsertTsBtn.addEventListener('click', () => {
                const stamp = (lecTimerEl?.textContent || '00:00').trim();
                const tag = `[${stamp}] `;
                const pos = lecTranscriptEl.selectionStart ?? lecTranscriptEl.value.length;
                lecTranscriptEl.value = lecTranscriptEl.value.slice(0, pos) + tag + lecTranscriptEl.value.slice(pos);
                lecTranscriptEl.focus();
            });
        }
    }

    win.ClassTrackVideoTranscript = {
        formatTimestamp,
        parseTimestampToSeconds,
        startLive,
        stopLive,
        importSubtitleFile,
        transcribeMediaSource,
        initTranscriptSearch
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initAllPanels);
    } else {
        initAllPanels();
    }
})();