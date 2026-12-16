// While a render runs the viewport is covered, so the canvas being resized for each frame is never seen stretching and
// shrinking. The cover shows a small live preview of the frame just drawn, or plain black when concealed.
export function createRenderCover({ view, canvas }) {
  const cover = document.createElement('div');
  cover.id = 'renderCover'; cover.hidden = true;
  cover.style.cssText = 'position:absolute;inset:0;z-index:6;background:#05080c;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#8290a2;font-size:12px';
  const label = document.createElement('div'); label.textContent = 'Rendering…';
  const preview = document.createElement('canvas'); preview.width = 320; preview.height = 180;
  preview.style.cssText = 'max-width:70%;max-height:62%;border-radius:6px;border:1px solid #2a3440;background:#000';
  cover.append(preview, label); view.append(cover);
  let concealed = false, cancelled = false, active = false, shown = '';
  const apply = () => { preview.hidden = concealed; label.textContent = concealed ? 'Render hidden — it keeps going' : 'Rendering…'; };
  const api = {
    begin() { cancelled = false; active = true; cover.hidden = false; canvas.style.visibility = 'hidden'; apply(); },
    end() { active = false; cover.hidden = true; canvas.style.visibility = ''; },
    /** Throws once Cancel has been pressed; call at the top of every frame. */
    check() { if (cancelled) throw new Error('Render cancelled'); },
    cancel() { if (active) cancelled = true; },
    isActive: () => active,
    isConcealed: () => concealed,
    toggleConceal() { concealed = !concealed; apply(); return concealed; },
    note(text) { if (text !== shown) { shown = text; if (!concealed) label.textContent = text; } },
    /** A canvas (Filament or 2D) as the preview. */
    showCanvas(source) { if (concealed || !active) return; const g = preview.getContext('2d'); preview.height = Math.round(preview.width * source.height / source.width); g.drawImage(source, 0, 0, preview.width, preview.height); },
    /** Raw RGBA from readPixels (bottom-up), sampled down so it costs almost nothing. */
    showPixels(pixels, width, height) {
      if (concealed || !active) return;
      const w = preview.width, h = preview.height = Math.max(1, Math.round(w * height / width)), g = preview.getContext('2d'), img = g.createImageData(w, h);
      for (let y = 0; y < h; y++) { const sy = Math.min(height - 1, ((h - 1 - y) * height / h) | 0); for (let x = 0; x < w; x++) { const s = (sy * width + Math.min(width - 1, (x * width / w) | 0)) * 4, d = (y * w + x) * 4; img.data[d] = pixels[s]; img.data[d + 1] = pixels[s + 1]; img.data[d + 2] = pixels[s + 2]; img.data[d + 3] = 255; } }
      g.putImageData(img, 0, 0);
    },
  };
  return api;
}
