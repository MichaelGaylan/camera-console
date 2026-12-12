import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CC_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-ai-'));
const { decide, matchFace, matchPlate, inZones, cleanCamAi, camAiDefaults, AddOns } = await import('../server/addons.js');
const { plateMatch, plateKey, plateText, nms, yolox } = await import('../server/ai/decode.js');
const { similarity } = await import('../server/ai/image.js');

// Two made-up face prints: a is "Gaylan", b is a stranger.
const a = Array.from({ length: 128 }, (_, i) => Math.sin(i)), b = Array.from({ length: 128 }, (_, i) => Math.cos(i * 3));
const near = a.map((v, i) => v + (i % 7 === 0 ? 0.3 : 0));
const store = (over = {}) => ({
  settings: { enabled: true, faces: true, plates: true, faceMatch: 0.45, keepDays: 30, ...over },
  groups: [{ id: 'family', name: 'Family' }, { id: 'gate', name: 'Gate access' }],
  people: [{ id: 'p1', name: 'Gaylan', groups: ['family'], plates: ['ABC1234'], faces: [{ id: 'f1', print: a }] },
    { id: 'p2', name: 'Neighbour', groups: ['gate'], plates: [], faces: [{ id: 'f2', print: b.map(v => -v) }] }],
});
const person = (box = [10, 10, 100, 300]) => ({ label: 'person', score: 0.9, box });
const car = { label: 'car', score: 0.8, box: [200, 100, 400, 250] };
const cam = (over = {}) => ({ ...camAiDefaults(), on: true, ...over });

test('nothing on the camera\'s list: no alert', () => {
  const d = decide({ objects: [{ label: 'dog', score: 0.9, box: [0, 0, 5, 5] }], faces: [], plates: [] }, cam(), store());
  assert.equal(d.verdict, 'nothing');
});

test('a family face with "alert for unknown" counts as known (opens the gate), no alert', () => {
  const d = decide({ objects: [person()], faces: [{ print: near }], plates: [] }, cam({ alertOn: 'unknown' }), store());
  assert.equal(d.verdict, 'known'); assert.deepEqual(d.names, ['Gaylan']); assert.equal(d.unknown.length, 0);
});

test('a stranger next to family still alerts, and no known actions', () => {
  const d = decide({ objects: [person(), person([150, 10, 240, 300])], faces: [{ print: near }, { print: b }], plates: [] }, cam({ alertOn: 'unknown' }), store());
  assert.equal(d.verdict, 'alert'); assert.match(d.reason, /Gaylan, unknown person/); assert.ok(d.unknown.length);
});

test('a person whose face can\'t be seen is unknown', () => {
  const d = decide({ objects: [person()], faces: [], plates: [] }, cam({ alertOn: 'unknown' }), store());
  assert.equal(d.verdict, 'alert'); assert.equal(d.reason, 'unknown person');
});

test('someone known but not on this camera\'s lists is unknown here', () => {
  const d = decide({ objects: [person()], faces: [{ print: near }], plates: [] }, cam({ alertOn: 'unknown', known: ['gate'] }), store());
  assert.equal(d.verdict, 'alert'); assert.match(d.reason, /not on this camera's list/);
});

test('a family plate, read with one wrong letter, counts as known', () => {
  const d = decide({ objects: [car], faces: [], plates: [{ text: 'A8C1234' }] }, cam({ alertOn: 'unknown' }), store());
  assert.equal(d.verdict, 'known'); assert.match(d.reason, /Gaylan's vehicle A8C1234/);
});

test('an unknown plate alerts and says the plate', () => {
  const d = decide({ objects: [car], faces: [], plates: [{ text: 'ZZZ999' }] }, cam({ alertOn: 'unknown' }), store());
  assert.equal(d.verdict, 'alert'); assert.equal(d.reason, 'unknown vehicle ZZZ999');
});

test('"any of these is seen" always alerts, naming who it was', () => {
  const d = decide({ objects: [person()], faces: [{ print: near }], plates: [] }, cam(), store());
  assert.equal(d.verdict, 'alert'); assert.equal(d.reason, 'Gaylan'); assert.equal(d.anyKnown, true);
});

test('faces are ignored while face recognition is off', () => {
  const d = decide({ objects: [person()], faces: [{ print: near }], plates: [] }, cam({ alertOn: 'unknown' }), store({ faces: false }));
  assert.equal(d.verdict, 'alert');
});

test('face and plate matching', () => {
  assert.equal(matchFace(near, store().people, 0.45).person.name, 'Gaylan');
  assert.equal(matchFace(b, store().people, 0.45).person, null);
  assert.equal(matchPlate('abc-1234', store().people).person.name, 'Gaylan');
  assert.equal(plateKey(' ab c-12 '), 'ABC12');
  assert.ok(plateMatch('ABC1234', 'ABC123')); // one missing character
  assert.ok(!plateMatch('AB12', 'AB13'));      // short plates must match exactly
  assert.ok(!plateMatch('ABC1234', 'XYZ1234'));
});

test('only things touching a motion zone count', () => {
  const zones = [{ x: 0, y: 0.5, w: 1, h: 0.5 }];
  const out = inZones([{ box: [0, 0, 50, 50] }, { box: [0, 150, 50, 300] }], zones, 640, 360);
  assert.equal(out.length, 1);
});

test('camera AI settings are checked', () => {
  const c = cleanCamAi({ on: true, look: ['person', 'robot'], minScore: 5, alertOn: 'x' });
  assert.deepEqual(c.look, ['person']); assert.equal(c.minScore, 0.95); assert.equal(c.alertOn, 'seen'); assert.equal(c.on, true);
});

test('plate text, overlapping boxes and face straightening', () => {
  const A = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_', probs = new Float32Array(10 * 37);
  'AB12______'.split('').forEach((ch, s) => { probs[s * 37 + A.indexOf(ch)] = 0.9; });
  assert.equal(plateText(probs, 10, A).text, 'AB12');
  // a car also scored as a truck is one vehicle
  assert.equal(nms([{ label: 'car', score: 0.8, box: [0, 0, 10, 10] }, { label: 'truck', score: 0.6, box: [0, 0, 10, 10] }]).length, 1);
  const pts = [[10, 10], [30, 10], [20, 20], [12, 30], [28, 30]], m = similarity(pts, pts);
  assert.ok(Math.abs(m.a - 1) < 1e-9 && Math.abs(m.b) < 1e-9);
});

test('YOLOX numbers turn into a box in picture pixels', () => {
  const out = new Float32Array(8400 * 85); // one person in the first 8 px cell
  out[0] = 0.5; out[1] = 0.5; out[2] = Math.log(4); out[3] = Math.log(8); out[4] = 0.9; out[5] = 0.9;
  const d = yolox(out, 640, { ratio: 0.5, dx: 0, dy: 0 }, 1280, 720, 0.4);
  assert.equal(d.length, 1); assert.equal(d[0].label, 'person'); assert.deepEqual(d[0].box, [0, 0, 40, 72]); // 32 x 64 box at (4, 4), half size, clipped at the edge
});

test('face recognition needs the notice confirmed, and Delete all face data wipes prints', () => {
  const ai = new AddOns(() => {});
  assert.throws(() => ai.saveSettings({ faces: true }), /confirm/);
  ai.saveSettings({ enabled: true, faces: true, consent: true });
  const p = ai.savePerson({ name: 'Gaylan', groups: ['family', 'nope'], plates: ['abc 1234'] });
  assert.deepEqual(p.groups, ['family']); assert.deepEqual(p.plates, ['ABC1234']);
  ai.addFace(p.id, { print: a, thumb: Buffer.from('x').toString('base64') });
  assert.equal(ai.person(p.id).faces.length, 1);
  ai.deleteFaceData();
  assert.equal(ai.person(p.id).faces.length, 0); assert.equal(ai.settings.faces, false); assert.equal(ai.settings.consentAt, null);
  assert.throws(() => ai.saveGroups([]), /at least one/);
});

test('AI objects only count when they touch a shape zone, not just its box (CAM-089)', () => {
  const zones = [{ pts: [[0, 0], [1, 0], [0, 1]], x: 0, y: 0, w: 1, h: 1 }]; // top-left half
  const out = inZones([{ box: [10, 10, 60, 60] }, { box: [560, 300, 630, 350] }], zones, 640, 360);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].box, [10, 10, 60, 60]);
});
