// Small SVG illustration kit for the Christmas flyers
const NS = 'http://www.w3.org/2000/svg';
let _seed = 3;
const rnd = () => (_seed = (_seed * 16807) % 2147483647) / 2147483647;
function seed(s) { _seed = s; }
function el(parent, n, a, text) {
  const e = document.createElementNS(NS, n);
  for (const k in a) e.setAttribute(k, a[k]);
  if (text) e.textContent = text;
  parent.appendChild(e); return e;
}
function defs(svg) {
  const d = el(svg, 'defs', {});
  d.innerHTML = `
  <radialGradient id="ballR" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#ff8a8a"/><stop offset=".45" stop-color="#d4172a"/><stop offset="1" stop-color="#7a0612"/></radialGradient>
  <radialGradient id="ballG" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fff2b0"/><stop offset=".45" stop-color="#e8b931"/><stop offset="1" stop-color="#8a6510"/></radialGradient>
  <radialGradient id="ballB" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#d6f0ff"/><stop offset=".45" stop-color="#4aa8e0"/><stop offset="1" stop-color="#1b4f80"/></radialGradient>
  <radialGradient id="ballS" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#d9dde3"/><stop offset="1" stop-color="#8a909a"/></radialGradient>
  <radialGradient id="glow"><stop offset="0" stop-color="#fff6c8" stop-opacity=".9"/><stop offset="1" stop-color="#fff6c8" stop-opacity="0"/></radialGradient>
  <linearGradient id="hatR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e8283a"/><stop offset="1" stop-color="#9c0b19"/></linearGradient>
  <filter id="soft"><feGaussianBlur stdDeviation="1.2"/></filter>
  <filter id="shadow" x="-20%" y="-20%" width="140%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity=".35"/></filter>`;
}
function snow(svg, n, w = 1080, h = 1350, op = .9) {
  for (let i = 0; i < n; i++) {
    const r = .8 + rnd() * rnd() * 5;
    el(svg, 'circle', { cx: rnd() * w, cy: rnd() * h, r, fill: '#fff', opacity: (.35 + rnd() * .65) * op });
  }
}
function flake(svg, x, y, s, op = .8, color = '#fff') {
  const g = el(svg, 'g', { transform: `translate(${x} ${y})`, stroke: color, 'stroke-width': s / 9, 'stroke-linecap': 'round', opacity: op, fill: 'none' });
  for (let i = 0; i < 6; i++) {
    const a = i * 60;
    const arm = el(g, 'g', { transform: `rotate(${a})` });
    el(arm, 'line', { x1: 0, y1: 0, x2: 0, y2: -s });
    el(arm, 'path', { d: `M${-s * .25},${-s * .75} L0,${-s * .55} L${s * .25},${-s * .75}` });
  }
}
function lights(svg, y0, sag, colors, w = 1080) {
  const d = `M-20,${y0} Q${w / 4},${y0 + sag} ${w / 2},${y0} Q${w * 3 / 4},${y0 + sag} ${w + 20},${y0}`;
  el(svg, 'path', { d, stroke: '#1b1b1b', 'stroke-width': 3, fill: 'none' });
  const path = svg.lastChild, L = path.getTotalLength();
  let i = 0;
  for (let s = 40; s < L - 20; s += 58, i++) {
    const p = path.getPointAtLength(s), c = colors[i % colors.length];
    el(svg, 'circle', { cx: p.x, cy: p.y + 20, r: 26, fill: c, opacity: .28, filter: 'url(#soft)' });
    el(svg, 'rect', { x: p.x - 5, y: p.y - 2, width: 10, height: 9, rx: 2, fill: '#333' });
    el(svg, 'ellipse', { cx: p.x, cy: p.y + 19, rx: 8, ry: 13, fill: c });
    el(svg, 'ellipse', { cx: p.x - 2.5, cy: p.y + 14, rx: 2.5, ry: 4, fill: '#fff', opacity: .7 });
  }
}
function pine(svg, x, base, h, o = {}) {
  const g = el(svg, 'g', {});
  const tiers = o.tiers || 5, w = h * (o.ratio || .62);
  const greens = o.greens || ['#0f5a2a', '#17733a', '#1f8a45'];
  const trunkH = h * .09;
  el(g, 'rect', { x: x - w * .07, y: base - trunkH, width: w * .14, height: trunkH + 2, fill: '#5a3418' });
  const top = base - h;
  const tierPts = [];
  for (let t = 0; t < tiers; t++) {
    const f0 = t / tiers, f1 = (t + 1) / tiers;
    const yTop = top + (h - trunkH) * f0 * .9, yBot = top + (h - trunkH) * (f1 * .86 + .14);
    const halfW = w / 2 * (.35 + .65 * f1);
    // wavy bottom edge
    let d = `M${x},${yTop - (t ? 0 : 0)} L${x + halfW},${yBot}`;
    const waves = 3 + t;
    for (let k = waves; k > 0; k--) {
      const xa = x - halfW + (2 * halfW) * (k / waves), xb = x - halfW + (2 * halfW) * ((k - 1) / waves);
      d += ` Q${(xa + xb) / 2},${yBot + h * .035} ${xb},${yBot}`;
    }
    d += ' Z';
    el(g, 'path', { d, fill: greens[t % greens.length] });
    // shading on right half
    el(g, 'path', { d: `M${x},${yTop} L${x + halfW},${yBot} L${x},${yBot + h * .02} Z`, fill: '#000', opacity: .12 });
    if (o.snow !== false) {
      el(g, 'path', { d: `M${x - halfW * .92},${yBot - 2} Q${x - halfW * .5},${yBot + h * .03} ${x - halfW * .15},${yBot - 1} Q${x + halfW * .2},${yBot + h * .028} ${x + halfW * .55},${yBot - 1} Q${x + halfW * .8},${yBot + h * .02} ${x + halfW * .95},${yBot - 2}`, stroke: '#fff', 'stroke-width': h * .018, fill: 'none', 'stroke-linecap': 'round', opacity: .95 });
    }
    tierPts.push([yTop, yBot, halfW]);
  }
  // garland
  if (o.garland) {
    tierPts.forEach(([yt, yb, hw], i) => {
      if (i === 0) return;
      const yy = yt + (yb - yt) * .55, hw2 = hw * .75;
      el(g, 'path', { d: `M${x - hw2},${yy - 10} Q${x},${yy + 30} ${x + hw2},${yy - 20}`, stroke: o.garland, 'stroke-width': 4, fill: 'none', 'stroke-dasharray': '2 7', 'stroke-linecap': 'round' });
    });
  }
  // ornaments
  const orn = o.ornaments || 0, balls = o.balls || ['url(#ballR)', 'url(#ballG)'];
  const placed = [];
  for (let i = 0; i < orn * 6 && placed.length < orn; i++) {
    const t = .18 + rnd() * .78, yy = top + (h - trunkH) * t;
    const hw = w / 2 * (.2 + .75 * t) * .8, xx = x + (rnd() * 2 - 1) * hw;
    if (placed.some(([a, b]) => Math.hypot(a - xx, b - yy) < h * .075)) continue;
    placed.push([xx, yy]);
    const r = h * (.022 + rnd() * .012);
    if (o.custom && rnd() < (o.customRate || .35)) { o.custom(g, xx, yy, r); continue; }
    el(g, 'circle', { cx: xx, cy: yy, r, fill: balls[Math.floor(rnd() * balls.length)] });
    el(g, 'rect', { x: xx - r * .3, y: yy - r * 1.25, width: r * .6, height: r * .4, fill: '#c9a227' });
  }
  if (o.bulbs) for (let i = 0; i < o.bulbs; i++) {
    const t = .1 + rnd() * .85, yy = top + (h - trunkH) * t, hw = w / 2 * (.2 + .75 * t) * .85, xx = x + (rnd() * 2 - 1) * hw;
    el(g, 'circle', { cx: xx, cy: yy, r: 9, fill: 'url(#glow)' });
    el(g, 'circle', { cx: xx, cy: yy, r: 2.6, fill: '#fff8d0' });
  }
  if (o.star) star5(g, x, top - h * .01, h * .06, o.star);
  return g;
}
function star5(p, x, y, r, fill) {
  let pts = [];
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * .45 : r; pts.push(`${x + rr * Math.cos(a)},${y + rr * Math.sin(a)}`); }
  el(p, 'circle', { cx: x, cy: y, r: r * 2.2, fill: 'url(#glow)' });
  el(p, 'polygon', { points: pts.join(' '), fill, stroke: '#fff3c4', 'stroke-width': 2 });
}
function hills(svg, y, fill, amp = 40, w = 1080, h = 1350) {
  let d = `M0,${h} L0,${y}`;
  const n = 4;
  for (let i = 0; i < n; i++) {
    const x0 = w * i / n, x1 = w * (i + 1) / n, a = amp * (.5 + rnd());
    d += ` Q${(x0 + x1) / 2},${y - a * (i % 2 ? 1 : -.4)} ${x1},${y + (rnd() - .5) * amp * .6}`;
  }
  d += ` L${w},${h} Z`;
  el(svg, 'path', { d, fill });
}
function gift(svg, x, y, w, h, box, ribbon) {
  const g = el(svg, 'g', {});
  el(g, 'rect', { x, y, width: w, height: h, fill: box, rx: 3 });
  el(g, 'rect', { x: x - 4, y, width: w + 8, height: h * .22, fill: box, rx: 3, opacity: .9 });
  el(g, 'rect', { x: x + w / 2 - w * .07, y, width: w * .14, height: h, fill: ribbon });
  el(g, 'rect', { x: x - 4, y: y + h * .06, width: w + 8, height: h * .1, fill: ribbon });
  el(g, 'path', { d: `M${x + w / 2},${y} C${x + w * .2},${y - h * .45} ${x + w * .05},${y - h * .05} ${x + w / 2},${y}`, fill: ribbon });
  el(g, 'path', { d: `M${x + w / 2},${y} C${x + w * .8},${y - h * .45} ${x + w * .95},${y - h * .05} ${x + w / 2},${y}`, fill: ribbon });
  el(g, 'rect', { x: x + w / 2 + w * .07 - 1, y: y + h * .22, width: w * .43 - w * .07, height: h * .78, fill: '#000', opacity: .12 });
  return g;
}
// Santa hat, drawn so that (0,0) is the centre of the fur band; width ~ 200*s
function santaHat(svg, x, y, s, rot) {
  const g = el(svg, 'g', { transform: `translate(${x} ${y}) rotate(${rot}) scale(${s})`, filter: 'url(#shadow)' });
  el(g, 'path', { d: 'M-88,-8 C-80,-90 -20,-150 50,-150 C95,-150 120,-120 128,-78 C110,-108 82,-112 62,-96 C40,-78 60,-40 82,-8 Z', fill: 'url(#hatR)' });
  el(g, 'path', { d: 'M-40,-20 C-30,-80 0,-120 40,-138', stroke: '#fff', 'stroke-width': 6, opacity: .18, fill: 'none', 'stroke-linecap': 'round' });
  el(g, 'rect', { x: -102, y: -26, width: 204, height: 46, rx: 23, fill: '#fbfbf8' });
  for (let i = 0; i < 14; i++) el(g, 'circle', { cx: -90 + i * 13.5, cy: -26 + (i % 2) * 3, r: 8, fill: '#fff' });
  for (let i = 0; i < 14; i++) el(g, 'circle', { cx: -90 + i * 13.5, cy: 20 - (i % 2) * 3, r: 8, fill: '#f0f0ec' });
  el(g, 'circle', { cx: 132, cy: -70, r: 28, fill: '#fbfbf8' });
  for (let i = 0; i < 9; i++) { const a = i * 40 * Math.PI / 180; el(g, 'circle', { cx: 132 + Math.cos(a) * 20, cy: -70 + Math.sin(a) * 20, r: 11, fill: '#fff' }); }
  return g;
}
