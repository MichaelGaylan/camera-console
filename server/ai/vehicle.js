// Vehicle recognition (CAM-100): what kind of vehicle it is (car, SUV, pickup, van, box truck),
// whether it's a delivery truck (USPS, UPS, FedEx, Amazon, DHL), and its color.
// Kind and delivery come from Google's SigLIP picture model (Apache-2.0) compared with a few
// fixed descriptions worked out ahead of time (vehicle-prompts.json), so no training was needed
// and no text model ships. Color is counted from the picture's pixels, no model.
// Pure functions here, so they can be tested without the model.
import fs from 'node:fs';

export const PROMPTS = JSON.parse(fs.readFileSync(new URL('./vehicle-prompts.json', import.meta.url), 'utf8'));

// How each delivery company reads in alerts. The names only describe what was seen.
export const DELIVERY = { usps: 'Mail truck', ups: 'UPS truck', fedex: 'FedEx truck', amazon: 'Amazon van', dhl: 'DHL van' };
// Sure enough to say it: delivery needs more, since a wrong "Mail truck" could skip an alert.
export const SURE = { delivery: 0.6, type: 0.45 };

const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

// Chances (adding up to 1) for each class in a group, from one picture's 768-number embedding.
// Each class is as close as its best-matching description.
export function scores(emb, group, P = PROMPTS) {
  const z = Object.entries(P.groups[group]).map(([c, v]) => [c, Math.max(...v.emb.map(t => P.scale * dot(emb, t) + P.bias))]);
  const top = Math.max(...z.map(x => x[1])), ex = z.map(([c, v]) => [c, Math.exp(v - top)]), sum = ex.reduce((s, x) => s + x[1], 0);
  return Object.fromEntries(ex.map(([c, v]) => [c, v / sum]));
}
const best = o => Object.entries(o).sort((a, b) => b[1] - a[1])[0];

// What one vehicle is. label = what YOLOX called it (car, truck, bus, motorcycle).
export function classify(emb, label, P = PROMPTS) {
  const [d, ds] = best(scores(emb, 'delivery', P));
  let [type, ts] = best(scores(emb, 'body', P));
  if (label === 'bus') { type = 'bus'; ts = 1; }
  if (label === 'motorcycle') { type = 'motorcycle'; ts = 1; }
  return { delivery: d !== 'none' && ds >= SURE.delivery ? d : null, deliveryScore: +ds.toFixed(2),
    type: ts >= SURE.type ? type : null, typeScore: +ts.toFixed(2) };
}

// Main color of the vehicle, from the middle of its box (less road, sky and tyres).
// img = RGBA crop of the vehicle. Returns a color word, or null if nothing stands out.
export function colorOf(img) {
  const { width: w, height: h, data } = img, count = {};
  let n = 0;
  for (let y = Math.floor(h * 0.25); y < h * 0.75; y += 2) for (let x = Math.floor(w * 0.15); x < w * 0.85; x += 2) {
    const o = (y * w + x) * 4, c = colorName(data[o], data[o + 1], data[o + 2]);
    count[c] = (count[c] || 0) + 1; n++;
  }
  if (!n) return null;
  const list = Object.entries(count).sort((a, b) => b[1] - a[1]);
  // Windows, tyres and shadows are dark: a real color covering a quarter of the middle wins over black.
  const colorful = list.find(([c, k]) => !['black', 'gray', 'silver', 'white'].includes(c) && k / n >= 0.25);
  const [c, k] = list[0][0] === 'black' && colorful ? colorful : list[0];
  return k / n >= 0.3 ? c : null;
}
// One pixel's color word.
export function colorName(r, g, b) {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, d = mx - mn, s = mx ? d / mx : 0;
  if (mx < 0.2) return 'black';
  if (s < 0.18 || d < 0.08) return mx > 0.78 ? 'white' : mx > 0.5 ? 'silver' : mx > 0.3 ? 'gray' : 'black';
  let hue = mx === r / 255 ? 60 * (((g - b) / 255 / d) % 6) : mx === g / 255 ? 60 * ((b - r) / 255 / d + 2) : 60 * ((r - g) / 255 / d + 4);
  if (hue < 0) hue += 360;
  if ((hue < 45 && hue >= 12) && mx < 0.6) return 'brown';
  if (hue < 12 || hue >= 335) return 'red';
  if (hue < 45) return 'orange';
  if (hue < 70) return mx < 0.55 ? 'brown' : 'yellow';
  if (hue < 165) return 'green';
  if (hue < 255) return 'blue';
  if (hue < 300) return 'purple';
  return 'red';
}

// Words for alerts: "white pickup", "Mail truck", or "" when nothing is known.
export function describe(v) {
  if (!v) return '';
  if (v.delivery) return DELIVERY[v.delivery];
  return [v.color, v.type].filter(Boolean).join(' ');
}
