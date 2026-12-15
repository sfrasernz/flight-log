// Reading Hobbs and Tach totals from a photo of the EIS "Aircraft Timers" page.

// Shrink the photo before upload: phone photos are 3–12 MB, the model needs far less.
export async function photoToDataUrl(file, maxEdge = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Couldn't open that photo"));
      i.src = url;
    });
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readTimers(dataUrl, accessToken) {
  let res;
  try {
    res = await fetch('/api/read-timers', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ image: dataUrl }),
    });
  } catch {
    throw new Error('No connection. Enter the numbers by hand.');
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Reading failed (${res.status})`);
  return body;
}

// Warnings for a reading, compared with the start values on the form
// (which are the previous flight's end values for this aircraft).
export function checkReading({ hobbsStart, tachStart, hobbs, tach, hobbsCurrent }) {
  const w = [];
  const f = (x) => Number(x).toFixed(1);
  const check = (label, start, end) => {
    if (end == null) return w.push(`${label} wasn't read. Enter it by hand.`);
    if (start == null) return;
    const d = end - start;
    if (d < 0) w.push(`${label} ${f(end)} is lower than the start reading ${f(start)}.`);
    else if (d > 15) w.push(`${label} is ${f(d)} hrs past the start reading ${f(start)}. Check it.`);
  };
  check('Hobbs', hobbsStart, hobbs);
  check('Tacho', tachStart, tach);
  if (hobbs != null && hobbsStart != null && hobbsCurrent > 0 && Math.abs(hobbs - hobbsStart - hobbsCurrent) > 0.15)
    w.push(`The EIS shows ${f(hobbsCurrent)} hrs this flight, but Hobbs end minus start is ${f(hobbs - hobbsStart)}.`);
  return w;
}
