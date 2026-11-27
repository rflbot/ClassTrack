// FSD Section 7.1 & 8.1: Image Contrast Normalization + Asynchronous Tesseract.js OCR
window.ClassTrackOCR = (() => {
    function normalizeForOcr(imageUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
                const canvas = document.createElement('canvas');
                canvas.width = img.naturalWidth;
                canvas.height = img.naturalHeight;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0);

                // Grayscale + contrast boost for whiteboard markers (FSD Sec 8.1)
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const d = imgData.data;
                for (let i = 0; i < d.length; i += 4) {
                    const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                    const enhanced = gray > 140 ? 255 : Math.max(0, gray * 0.85);
                    d[i] = d[i + 1] = d[i + 2] = enhanced;
                }
                ctx.putImageData(imgData, 0, 0);
                resolve(canvas.toDataURL('image/jpeg', 0.9));
            };
            img.onerror = reject;
            img.src = imageUrl;
        });
    }

    async function extractMissingMarkers(markers, onStatus) {
        const pending = markers.filter(m => !m.ocrExtractedText || !m.ocrExtractedText.trim());
        if (pending.length === 0) {
            onStatus('All board snaps indexed.');
            return 0;
        }

        let processed = 0;
        for (const m of pending) {
            onStatus(`Scanning board ${processed + 1} of ${pending.length}...`);
            try {
                const normalizedDataUrl = await normalizeForOcr(m.imagePath);
                const result = await Tesseract.recognize(normalizedDataUrl, 'eng');
                const cleanText = (result.data.text || '').replace(/\s+/g, ' ').trim();

                await fetch(`/api/sessions/markers/${encodeURIComponent(m.markerId)}/ocr`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ocrExtractedText: cleanText })
                });

                m.ocrExtractedText = cleanText;
                processed++;
            } catch (err) {
                console.warn('OCR failed for marker', m.markerId, err);
            }
        }
        onStatus(`Indexed ${processed} board snap${processed === 1 ? '' : 's'}.`);
        return processed;
    }

    return { extractMissingMarkers };
})();