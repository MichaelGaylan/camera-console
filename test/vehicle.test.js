// Vehicle recognition (CAM-100): delivery trucks, kind and color, and how they change alerts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.CC_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-veh-'));
const { decide, camAiDefaults, cleanCamAi, AddOns } = await import('../server/addons.js');
const { classify, scores, colorOf, colorName, describe, PROMPTS } = await import('../server/ai/vehicle.js');
const { NEEDS, MODELS } = await import('../server/ai/models.js');

const store = () => ({ settings: { enabled: true, faces: false, plates: true, vehicles: true, faceMatch: 0.45 },
  groups: [{ id: 'family', name: 'Family' }], people: [{ id: 'p1', name: 'Gaylan', groups: ['family'], plates: ['ABC1234'], faces: [] }] });
const cam = (over = {}) => ({ ...camAiDefaults(), on: true, ...over });
const truck = (vehicle, box = [100, 100, 300, 250]) => ({ label: 'truck', score: 0.8, box, vehicle });
const usps = { delivery: 'usps', type: 'van', color: 'white' };

test('a mail truck says "Mail truck arrived"', () => {
  const d = decide({ objects: [truck(usps)], faces: [], plates: [] }, cam(), store());
  assert.equal(d.verdict, 'alert'); assert.equal(d.reason, 'Mail truck arrived');
});

test('delivery vehicles ticked as known on the camera: no alert, known actions run', () => {
  const d = decide({ objects: [truck(usps)], faces: [], plates: [] }, cam({ alertOn: 'unknown', known: ['family', 'delivery'] }), store());
  assert.equal(d.verdict, 'known'); assert.equal(d.anyKnown, true); assert.deepEqual(d.names, ['Mail truck']); assert.equal(d.reason, 'Mail truck arrived');
});

test('delivery vehicles not ticked: a delivery truck still alerts in "unknown" mode', () => {
  const d = decide({ objects: [truck({ delivery: 'ups', type: 'box truck', color: 'brown' })], faces: [], plates: [] }, cam({ alertOn: 'unknown' }), store());
  assert.equal(d.verdict, 'alert'); assert.equal(d.reason, 'UPS truck arrived');
});

test('an unknown vehicle is described by color and kind, with its plate', () => {
  const pickup = truck({ delivery: null, type: 'pickup', color: 'white' });
  assert.equal(decide({ objects: [pickup], faces: [], plates: [] }, cam({ alertOn: 'unknown' }), store()).reason, 'unknown white pickup');
  const d = decide({ objects: [pickup], faces: [], plates: [{ text: 'ZZZ999', box: [180, 200, 220, 215] }] }, cam({ alertOn: 'unknown' }), store());
  assert.equal(d.reason, 'unknown white pickup ZZZ999');
});

test('own car matched by plate stays known, and the plate goes with the right vehicle', () => {
  const mine = truck({ delivery: null, type: 'SUV', color: 'blue' }, [0, 0, 100, 100]);
  const mail = truck(usps, [200, 0, 400, 150]);
  const d = decide({ objects: [mine, mail], faces: [], plates: [{ text: 'ABC1234', box: [40, 80, 60, 90] }] }, cam({ alertOn: 'unknown', known: ['family', 'delivery'] }), store());
  assert.equal(d.verdict, 'known'); assert.equal(d.reason, "Gaylan's vehicle ABC1234, Mail truck arrived");
});

test('without vehicle recognition, alerts read as before', () => {
  const d = decide({ objects: [truck(undefined), truck(undefined, [0, 0, 50, 50])], faces: [], plates: [] }, cam(), store());
  assert.equal(d.reason, '2 vehicles');
});

test('color words from pixels', () => {
  assert.equal(colorName(250, 250, 250), 'white'); assert.equal(colorName(10, 10, 10), 'black');
  assert.equal(colorName(200, 30, 30), 'red'); assert.equal(colorName(40, 80, 200), 'blue');
  assert.equal(colorName(100, 65, 30), 'brown'); assert.equal(colorName(250, 205, 0), 'yellow');
  assert.equal(colorName(150, 150, 155), 'silver');
  // a red car with dark windows across the middle is still red
  const w = 40, h = 40, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, dark = y < 20; data.set(dark ? [15, 15, 15, 255] : [200, 30, 30, 255], o); }
  assert.equal(colorOf({ width: w, height: h, data }), 'red');
});

test('kinds and delivery from the picture model\'s numbers', () => {
  // A picture embedding equal to the first USPS description is a mail truck.
  const e = PROMPTS.groups.delivery.usps.emb[0];
  const s = scores(e, 'delivery'); assert.ok(Math.abs(Object.values(s).reduce((a, b) => a + b) - 1) < 1e-9);
  const v = classify(e, 'truck'); assert.equal(v.delivery, 'usps');
  assert.equal(classify(PROMPTS.groups.body.pickup.emb[0], 'car').type, 'pickup');
  assert.equal(classify(e, 'bus').type, 'bus');
  assert.equal(describe({ delivery: null, type: 'pickup', color: 'white' }), 'white pickup');
  assert.equal(describe({ delivery: 'amazon' }), 'Amazon van');
});

test('vehicle recognition setting, model and camera option', () => {
  assert.deepEqual(NEEDS.vehicles, ['vehicleKind']); assert.match(MODELS.vehicleKind.license, /Apache-2.0/);
  const ai = new AddOns(() => {});
  assert.equal(ai.settings.vehicles, false);
  ai.saveSettings({ enabled: true, vehicles: true });
  assert.ok(ai.needed().includes('vehicleKind'));
  assert.equal(cleanCamAi({}).vehicles, true); assert.equal(cleanCamAi({ vehicles: false }).vehicles, false);
  assert.equal(cleanCamAi({}, { ...camAiDefaults(), vehicles: undefined }).vehicles, true); // cameras saved before 0.23.0
});
