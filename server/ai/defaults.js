// Each camera's AI settings (the AI tab in camera settings).
import { KINDS } from './decode.js';
const str = (v, n) => String(v ?? '').trim().slice(0, n);

export function camAiDefaults() {
  return { on: false, look: ['person', 'vehicle'], minScore: 0.5, alertOn: 'seen', known: ['family'], faces: true, plates: true, vehicles: true, hiRes: false };
}
export function cleanCamAi(b, prev = camAiDefaults()) {
  const a = b || {}, n = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  return {
    on: typeof a.on === 'boolean' ? a.on : prev.on,
    look: Array.isArray(a.look) ? a.look.filter(k => KINDS[k]) : prev.look,
    minScore: n(a.minScore, 0.2, 0.95, prev.minScore),
    alertOn: a.alertOn === 'unknown' ? 'unknown' : a.alertOn === 'seen' ? 'seen' : prev.alertOn,
    known: Array.isArray(a.known) ? a.known.map(x => str(x, 40)).slice(0, 20) : prev.known,
    faces: typeof a.faces === 'boolean' ? a.faces : prev.faces,
    plates: typeof a.plates === 'boolean' ? a.plates : prev.plates,
    vehicles: typeof a.vehicles === 'boolean' ? a.vehicles : prev.vehicles ?? true,
    hiRes: typeof a.hiRes === 'boolean' ? a.hiRes : prev.hiRes,
  };
}
