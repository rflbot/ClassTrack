// FSD Section 7.1 & 8.1: Auto-Contrast Grayscale Normalization + Tesseract.js OCR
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

                // Auto-contrast grayscale (preserves faint ink in indoor lighting)
                const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const d = imgData.data;
                let min = 255, max = 0;

                for (let i = 0; i < d.length; i += 4) {
                    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                    if (g < min) min = g;
                    if (g > max) max = g;
                }

                const range = Math.max(1, max - min);
                for (let i = 0; i < d.length; i += 4) {
                    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                    const stretched = ((g - min) / range) * 255;
                    d[i] = d[i + 1] = d[i + 2] = stretched;
                }

                ctx.putImageData(imgData, 0, 0);
                resolve(canvas.toDataURL('image/png'));
            };
            img.onerror = reject;
            img.src = imageUrl;
        });
    }

    async function extractMissingMarkers(markers, onStatus) {
        if (!markers || markers.length === 0) {
            onStatus('No board snapshots to scan.');
            return 0;
        }

        let processed = 0;
        let lastPreview = '';

        for (const m of markers) {
            onStatus(`Scanning board ${processed + 1} of ${markers.length}...`);
            try {
                const normalizedDataUrl = await normalizeForOcr(m.imagePath);
                const result = await Tesseract.recognize(normalizedDataUrl, 'eng');

                // Preserve line breaks instead of collapsing into a single paragraph
                const cleanText = (result.data.text || '')
                    .split('\n')
                    .map(line => line.replace(/[ \t]+/g, ' ').trim())
                    .filter(line => line.length > 0)
                    .join('\n');

                await fetch(`/api/sessions/markers/${encodeURIComponent(m.markerId)}/ocr`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ ocrExtractedText: cleanText })
                });

                m.ocrExtractedText = cleanText;
                if (cleanText) lastPreview = cleanText.replace(/\n/g, ' ').slice(0, 60);
                processed++;
            } catch (err) {
                console.warn('OCR failed for marker', m.markerId, err);
            }
        }

        onStatus(lastPreview
            ? `Indexed ${processed} board snap(s): "${lastPreview}..."`
            : `Scanned ${processed} snap(s), but no readable text was detected.`);
        return processed;
    }

    return { extractMissingMarkers };
})();