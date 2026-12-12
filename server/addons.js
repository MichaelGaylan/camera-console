// Add-ons: AI that checks each motion alert for people, vehicles and animals, and (when turned on)
// recognises faces and plates from your own lists, like Family. Known people can open a gate;
// anyone unknown sets off the alert.
// Privacy: face prints, plates and pictures stay in data/ai.json and data/faces on this computer,
// face recognition is off until the owner turns it on and confirms the notice, and old sightings
// are deleted after "Keep for" days.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { DATA } from './store.js';
import { KINDS, kindOf, cosine, plateKey, plateMatch } from './ai/decode.js';
import { NEEDS, MODELS, haveModel, modelStatus, download } from './ai/models.js';
import { inputArgs } from './recorder.js';
import { inZone } from './motion.js';
import { DELIVERY, describe } from './ai/vehicle.js';
export { camAiDefaults, cleanCamAi } from './ai/defaults.js';

const FILE = path.join(DATA, 'ai.json');
export const FACE_DIR = path.join(DATA, 'faces');
const id = () => crypto.randomBytes(6).toString('hex');
const str = (v, n) => String(v ?? '').trim().slice(0, n);

export function aiDefaults() {
  return {
    settings: { enabled: false, faces: false, plates: false, vehicles: false, consentAt: null, keepDays: 30, faceMatch: 0.45 },
    groups: [{ id: 'family', name: 'Family' }],
    people: [], // { id, name, groups: [groupId], plates: ['ABC123'], faces: [{ id, print: [128], at }] }
    seen: [],   // recent faces and plates nobody was matched to, so they can be added to a person
  };
}
// ---- Matching (pure, tested in test/addons.test.js) ----
// Best person for a face print, if any is close enough.
export function matchFace(print, people, threshold) {
  let best = null, score = 0;
  for (const p of people) for (const f of p.faces || []) { const s = cosine(print, f.print); if (s > score) { score = s; best = p; } }
  return score >= threshold ? { person: best, score } : { person: null, score };
}
export function matchPlate(text, people) {
  for (const p of people) for (const pl of p.plates || []) if (plateMatch(text, pl)) return { person: p, plate: plateKey(pl) };
  return { person: null };
}

// Decide what one AI look means for a camera.
// Returns { verdict: 'nothing' | 'alert' | 'known', reason, names, plates, unknown }.
export function decide(result, camAi, store) {
  const S = store.settings, look = camAi.look || [];
  const seen = result.objects.filter(o => look.includes(kindOf(o.label)) && o.score >= camAi.minScore);
  if (!seen.length) return { verdict: 'nothing', reason: 'motion, but no ' + look.join(' or ') + ' seen' };
  const allowed = new Set(camAi.known || []);
  const ok = p => p && p.groups.some(g => allowed.has(g));
  const count = k => seen.filter(o => kindOf(o.label) === k).length;
  const faces = S.faces && camAi.faces ? result.faces.map(f => ({ ...f, ...matchFace(f.print, store.people, S.faceMatch) })) : [];
  const plates = S.plates && camAi.plates ? result.plates.map(p => ({ ...p, ...matchPlate(p.text, store.people) })) : [];
  const knownFaces = faces.filter(f => ok(f.person)), knownPlates = plates.filter(p => ok(p.person));
  const names = [...new Set([...knownFaces, ...knownPlates].map(x => x.person.name))];
  const parts = [], unknown = [];
  const people = count('person'), cars = count('vehicle'), animals = count('animal');
  if (people) {
    const who = [...new Set(knownFaces.map(f => f.person.name))];
    const strangers = Math.max(0, people - knownFaces.length);
    if (who.length) parts.push(who.join(', '));
    if (strangers) { const t = strangers === 1 ? 'unknown person' : strangers + ' unknown people'; parts.push(t); unknown.push(t); }
    // Someone recognised but not on this camera's lists still counts as unknown here.
    for (const f of faces.filter(f => f.person && !ok(f.person))) parts.push(f.person.name + ' (not on this camera\'s list)');
  }
  const deliveries = [];
  if (cars) {
    // Pair each plate with the vehicle it was found on (plates without a box go to vehicles in order).
    const vehicles = seen.filter(o => kindOf(o.label) === 'vehicle'), free = [...plates];
    const pairs = vehicles.map(v => { const i = free.findIndex(p => p.box && v.box && within(p.box, v.box)); return { v, p: i >= 0 ? free.splice(i, 1)[0] : null }; });
    for (const x of pairs) if (!x.p && free.length) x.p = free.shift();
    let plain = 0;
    for (const { v, p } of pairs) {
      const what = describe(v.vehicle), d = v.vehicle?.delivery;
      if (p && ok(p.person)) parts.push(`${p.person.name}'s vehicle ${p.text}`);
      else if (d) {
        // Delivery trucks count as known where the camera ticks "Delivery vehicles" (CAM-100).
        parts.push(DELIVERY[d] + ' arrived'); deliveries.push(DELIVERY[d]);
        if (!allowed.has('delivery')) unknown.push(DELIVERY[d]);
      }
      else if (p) { parts.push(`unknown ${what || 'vehicle'} ${p.text}`); unknown.push('vehicle'); }
      else if (what) { parts.push('unknown ' + what); unknown.push('vehicle'); }
      else { plain++; unknown.push('vehicle'); }
    }
    for (const p of free) parts.push(ok(p.person) ? `${p.person.name}'s vehicle ${p.text}` : `unknown vehicle ${p.text}`); // more plates than vehicles
    if (plain) parts.push(plain === 1 ? 'vehicle' : plain + ' vehicles'); // vehicles whose plate couldn't be read
  }
  if (animals) { const t = animals === 1 ? seen.find(o => kindOf(o.label) === 'animal').label : animals + ' animals'; parts.push(t); unknown.push(t); }
  const reason = parts.join(', ');
  if (allowed.has('delivery')) for (const d of deliveries) if (!names.includes(d)) names.push(d);
  const anyKnown = names.length > 0;
  if (camAi.alertOn === 'unknown') return { verdict: unknown.length ? 'alert' : 'known', reason, names, plates: plates.map(p => p.text), unknown, anyKnown };
  return { verdict: 'alert', reason, names, plates: plates.map(p => p.text), unknown, anyKnown };
}

// Is box a (a plate) mostly inside box b (a vehicle)? Its middle is enough.
function within(a, b) { const x = (a[0] + a[2]) / 2, y = (a[1] + a[3]) / 2; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; }

// Only things that touch a motion zone count, so cars parked outside the zones don't set off alerts.
export function inZones(objects, zones, w, h) {
  if (!zones?.length || !w || !h) return objects;
  return objects.filter(o => zones.some(z => touches(z, o.box[0] / w, o.box[1] / h, o.box[2] / w, o.box[3] / h)));
}
// Does the object's box [l, t, r, b] (0..1) touch the zone? Boxes: overlap. Shapes: a corner of the
// shape inside the object, or one of 7 x 7 points across the object inside the shape.
function touches(z, l, t, r, b) {
  if (!(l < z.x + z.w && r > z.x && t < z.y + z.h && b > z.y)) return false;
  if (!Array.isArray(z.pts)) return true;
  if (z.pts.some(([u, v]) => u >= l && u <= r && v >= t && v <= b)) return true;
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) if (inZone(z, l + (r - l) * i / 6, t + (b - t) * j / 6)) return true;
  return false;
}

// ---- The add-on manager ----
export class AddOns {
  constructor(log) {
    this.log = log; // (text) => void, writes to the event log
    let s; try { s = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { s = {}; }
    const d = aiDefaults();
    this.store = { settings: { ...d.settings, ...s.settings }, groups: s.groups?.length ? s.groups : d.groups, people: s.people || [], seen: s.seen || [] };
    this.worker = null; this.jobs = new Map(); this.seq = 0; this.dl = null;
    fs.mkdirSync(FACE_DIR, { recursive: true });
    this.prune(); setInterval(() => this.prune(), 3600000).unref();
  }
  save() { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(this.store)); fs.renameSync(tmp, FILE); }
  get settings() { return this.store.settings; }

  // Which models are needed for what's turned on, and whether they're here.
  needed() { const S = this.settings; return [...NEEDS.objects, ...(S.faces ? NEEDS.faces : []), ...(S.plates ? NEEDS.plates : []), ...(S.vehicles ? NEEDS.vehicles : [])]; }
  ready() { return this.settings.enabled && NEEDS.objects.every(haveModel); }
  status() {
    return { settings: this.settings, models: modelStatus(), needed: this.needed(), missing: this.needed().filter(m => !haveModel(m)),
      downloading: this.dl ? { model: MODELS[this.dl.id].use, pct: this.dl.pct } : null, lastError: this.dlError || null };
  }
  async downloadMissing() {
    if (this.dl) return;
    this.dlError = null;
    try {
      for (const m of this.needed().filter(x => !haveModel(x))) {
        this.dl = { id: m, pct: 0 };
        await download(m, got => { this.dl.pct = Math.round(got / MODELS[m].bytes * 100); });
        this.log(`AI model downloaded: ${MODELS[m].use}`);
      }
    } catch (e) { this.dlError = e.message; this.log('AI model download failed: ' + e.message); }
    finally { this.dl = null; this.restart(); }
  }

  // Ask the worker thread. Times out so an alert is never held up for long.
  call(op, args, ms = 8000) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./ai/worker.js', import.meta.url));
      this.worker.on('message', m => { const j = this.jobs.get(m.id); if (!j) return; this.jobs.delete(m.id); clearTimeout(j.t); m.error ? j.no(new Error(m.error)) : j.ok(m.result); });
      this.worker.on('error', e => { this.log('AI stopped: ' + e.message + ' (it restarts by itself)'); this.restart(); });
      this.worker.on('exit', () => { this.worker = null; for (const j of this.jobs.values()) j.no(new Error('AI restarted')); this.jobs.clear(); });
    }
    return new Promise((ok, no) => {
      const n = ++this.seq, t = setTimeout(() => { this.jobs.delete(n); no(new Error('AI took too long')); }, ms);
      this.jobs.set(n, { ok, no, t }); this.worker.postMessage({ id: n, op, args });
    });
  }
  restart() { const w = this.worker; this.worker = null; if (w) w.terminate(); }

  // One look at a camera: what's there, who it is, and what to do. cam = Camera.
  async check(cam) {
    const S = this.settings, A = cam.cfg.ai;
    const want = { objects: true, faces: S.faces && A.faces && A.look.includes('person') && NEEDS.faces.every(haveModel),
      plates: S.plates && A.plates && A.look.includes('vehicle') && NEEDS.plates.every(haveModel),
      vehicles: S.vehicles && A.vehicles !== false && A.look.includes('vehicle') && NEEDS.vehicles.every(haveModel) };
    const small = cam.jpeg; if (!small) throw new Error('no picture yet');
    const big = (want.faces || want.plates || want.vehicles) && A.hiRes && cam.cfg.recordUrl ? await grabFrame(cam.ffmpegPath, cam.cfg.recordUrl, 5000, { transport: cam.transportFor(cam.cfg.recordUrl), user: cam.cfg.user, pass: cam.cfg.pass }).catch(() => null) : null;
    const result = await this.call('analyze', { small, big, want, minScore: Math.min(0.4, A.minScore) }, (big ? 10000 : 6000) + (want.vehicles ? 2000 : 0));
    result.objects = inZones(result.objects, cam.cfg.motion.zones, result.w, result.h);
    const d = decide(result, A, this.store);
    this.remember(cam, result, d);
    return { ...d, result };
  }

  // "Try a picture" (AI and people → Setup): what the AI makes of a photo, with nothing saved.
  async tryPicture(jpeg) {
    if (!this.ready()) throw new Error('Turn on AI and let the models download first.');
    const S = this.settings;
    const want = { objects: true, faces: false, plates: S.plates && NEEDS.plates.every(haveModel), vehicles: S.vehicles && NEEDS.vehicles.every(haveModel) };
    const r = await this.call('analyze', { small: jpeg, big: null, want, minScore: 0.4 }, 30000);
    const things = r.objects.map(o => {
      const v = o.vehicle, words = describe(v) || o.label;
      const plate = r.plates.find(p => within(p.box, o.box));
      return { label: o.label, score: +o.score.toFixed(2), text: words + (plate ? ' ' + plate.text : ''), vehicle: v || null };
    });
    return { ms: r.ms, w: r.w, h: r.h, things, vehiclesOn: want.vehicles };
  }

  // Keep faces and plates that matched nobody for a while, so they can be added to someone.
  remember(cam, result, d) {
    const S = this.settings; let changed = false;
    for (const f of result.faces || []) {
      if (!S.faces || matchFace(f.print, this.store.people, S.faceMatch).person) continue;
      if (this.store.seen.some(x => x.kind === 'face' && Date.now() - x.at < 60000 && cosine(x.print, f.print) > 0.6)) continue; // same face again
      const fid = id(); fs.writeFileSync(path.join(FACE_DIR, fid + '.jpg'), Buffer.from(f.thumb, 'base64'));
      this.store.seen.unshift({ id: fid, kind: 'face', at: Date.now(), cam: cam.cfg.name, print: f.print }); changed = true;
    }
    for (const p of result.plates || []) {
      if (!S.plates || matchPlate(p.text, this.store.people).person) continue;
      if (this.store.seen.some(x => x.kind === 'plate' && x.text === p.text && Date.now() - x.at < 600000)) continue;
      const fid = id(); fs.writeFileSync(path.join(FACE_DIR, fid + '.jpg'), Buffer.from(p.thumb, 'base64'));
      this.store.seen.unshift({ id: fid, kind: 'plate', at: Date.now(), cam: cam.cfg.name, text: p.text }); changed = true;
    }
    if (changed) { this.trimSeen(); this.save(); }
  }
  trimSeen() {
    const cut = Date.now() - this.settings.keepDays * 86400000;
    const drop = this.store.seen.filter((x, i) => x.at < cut || i >= 300);
    for (const x of drop) fs.rmSync(path.join(FACE_DIR, x.id + '.jpg'), { force: true });
    this.store.seen = this.store.seen.filter(x => !drop.includes(x));
    return drop.length;
  }
  prune() { if (this.trimSeen()) this.save(); }

  // ---- People and lists ----
  person(pid) { return this.store.people.find(p => p.id === pid); }
  publicPeople() {
    return { groups: this.store.groups,
      people: this.store.people.map(p => ({ id: p.id, name: p.name, groups: p.groups, plates: p.plates, faces: p.faces.map(f => ({ id: f.id, at: f.at })) })),
      seen: this.store.seen.map(x => ({ id: x.id, kind: x.kind, at: x.at, cam: x.cam, text: x.text })) };
  }
  savePerson(b, pid) {
    const groups = new Set(this.store.groups.map(g => g.id));
    let p = pid ? this.person(pid) : null;
    if (pid && !p) throw new Error('No such person.');
    if (!p) { p = { id: id(), name: '', groups: [], plates: [], faces: [] }; this.store.people.push(p); }
    if (b.name !== undefined) p.name = str(b.name, 60) || 'Someone';
    if (Array.isArray(b.groups)) p.groups = b.groups.filter(g => groups.has(g));
    if (Array.isArray(b.plates)) p.plates = [...new Set(b.plates.map(plateKey).filter(x => x.length >= 2))].slice(0, 10);
    this.save(); return p;
  }
  deletePerson(pid) {
    const p = this.person(pid); if (!p) return;
    for (const f of p.faces) fs.rmSync(path.join(FACE_DIR, f.id + '.jpg'), { force: true });
    this.store.people = this.store.people.filter(x => x !== p); this.save();
  }
  addFace(pid, face) {
    const p = this.person(pid); if (!p) throw new Error('No such person.');
    if (p.faces.length >= 20) throw new Error('This person already has 20 face pictures. Remove some first.');
    const fid = id(); fs.writeFileSync(path.join(FACE_DIR, fid + '.jpg'), Buffer.from(face.thumb, 'base64'));
    p.faces.push({ id: fid, print: face.print, at: Date.now() }); this.save(); return fid;
  }
  removeFace(pid, fid) {
    const p = this.person(pid); if (!p) return;
    p.faces = p.faces.filter(f => f.id !== fid); fs.rmSync(path.join(FACE_DIR, fid + '.jpg'), { force: true }); this.save();
  }
  // "Add to…" on something seen recently: a face picture or a plate becomes part of a person.
  claimSeen(sid, pid) {
    const x = this.store.seen.find(s => s.id === sid), p = this.person(pid);
    if (!x || !p) throw new Error('That picture is gone. It may have been deleted after the keep time.');
    if (x.kind === 'face') { if (p.faces.length >= 20) throw new Error('This person already has 20 face pictures.'); p.faces.push({ id: x.id, print: x.print, at: Date.now() }); }
    else if (!p.plates.includes(x.text)) p.plates.push(x.text);
    if (x.kind === 'plate') fs.rmSync(path.join(FACE_DIR, x.id + '.jpg'), { force: true });
    this.store.seen = this.store.seen.filter(s => s !== x); this.save();
  }
  forgetSeen(sid) { this.store.seen = this.store.seen.filter(s => { if (s.id !== sid) return true; fs.rmSync(path.join(FACE_DIR, s.id + '.jpg'), { force: true }); return false; }); this.save(); }
  saveGroups(list) {
    const out = []; const seenIds = new Set();
    for (const g of list || []) {
      const name = str(g.name, 40); if (!name) continue;
      let gid = str(g.id, 40) || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id();
      while (seenIds.has(gid)) gid += '-2';
      seenIds.add(gid); out.push({ id: gid, name });
    }
    if (!out.length) throw new Error('Keep at least one list.');
    this.store.groups = out.slice(0, 20);
    for (const p of this.store.people) p.groups = p.groups.filter(g => seenIds.has(g));
    this.save();
  }
  saveSettings(b) {
    const S = this.settings, n = (v, lo, hi, d) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    if (typeof b.enabled === 'boolean') S.enabled = b.enabled;
    if (typeof b.plates === 'boolean') S.plates = b.plates;
    if (typeof b.vehicles === 'boolean') S.vehicles = b.vehicles;
    if (typeof b.faces === 'boolean') {
      if (b.faces && !S.consentAt && b.consent !== true) throw new Error('Face recognition: tick the box to confirm you read the notice.');
      if (b.faces && !S.consentAt) S.consentAt = Date.now();
      S.faces = b.faces;
    }
    S.keepDays = n(b.keepDays, 1, 365, S.keepDays);
    S.faceMatch = n(b.faceMatch, 0.3, 0.8, S.faceMatch);
    this.save(); this.prune();
  }
  // Delete every face picture and print, and everything seen. People and plates stay.
  deleteFaceData() {
    for (const p of this.store.people) p.faces = [];
    this.store.seen = this.store.seen.filter(s => s.kind !== 'face');
    for (const f of fs.readdirSync(FACE_DIR)) if (!this.store.seen.some(s => s.id + '.jpg' === f)) fs.rmSync(path.join(FACE_DIR, f), { force: true });
    this.settings.faces = false; this.settings.consentAt = null; this.save();
  }
}

// One full-quality picture from the main stream (sharper faces and plates). About 1-3 seconds.
export function grabFrame(ffmpeg, url, ms = 5000, opt = {}) {
  return new Promise((ok, no) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', ...inputArgs(url, opt), '-an', '-frames:v', '1', '-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const parts = []; const t = setTimeout(() => { p.kill('SIGKILL'); no(new Error('main stream took too long')); }, ms);
    p.stdout.on('data', d => parts.push(d));
    p.on('error', e => { clearTimeout(t); no(e); });
    p.on('exit', () => { clearTimeout(t); const b = Buffer.concat(parts); b.length > 1000 ? ok(b) : no(new Error('no picture from the main stream')); });
  });
}
