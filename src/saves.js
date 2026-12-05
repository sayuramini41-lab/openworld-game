// Named save slots in localStorage. Every save is a new slot (001, 002, 003 ...).
// Nothing is ever overwritten or removed unless the player deletes it.
const KEY = 'owg_saves_v2';
const OLD_KEY = 'owg_save_v1';   // the single save of earlier versions: shown as slot 001, the original is left in place
export const NAME_MAX = 20;

// All slots, oldest first. null = storage is blocked or damaged (then nothing is written over it).
export function listSaves() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) { const l = JSON.parse(raw); return Array.isArray(l) ? l : null; }
    let old = null;
    try { old = JSON.parse(localStorage.getItem(OLD_KEY)); } catch (e) {}
    return old ? [{ id: 'v1', name: '001', data: old }] : [];
  } catch (e) { return null; }
}

function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch (e) { return false; }
}

// The next free number: one above the highest all-digit name.
export function nextName() {
  let n = 0;
  for (const s of listSaves() || []) if (/^\d+$/.test(s.name)) n = Math.max(n, Number(s.name));
  return String(n + 1).padStart(3, '0');
}

// Returns 'ok', 'used' (name already taken) or 'fail' (storage full / blocked). An empty name gets the next number.
export function addSave(name, data) {
  const list = listSaves();
  if (!list) return 'fail';
  name = String(name || '').trim().slice(0, NAME_MAX) || nextName();
  if (list.some(s => s.name.toLowerCase() === name.toLowerCase())) return 'used';
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  list.push({ id, name, data });
  return write(list) ? 'ok' : 'fail';
}

export function deleteSave(id) {
  const list = listSaves();
  return !!list && write(list.filter(s => s.id !== id));
}
