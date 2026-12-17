// Smoke tests for Inch & Soot Converter — zero dependencies (Node built-ins only).
// Run: node --test tests/smoke.mjs
// Loads the existing inline <script> from ../index.html into a minimal fake DOM
// (via node:vm). No production code is modified or refactored.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(m, 'inline <script> block not found in index.html');
const productionJs = m[1];

/* ---------------- minimal fake DOM ---------------- */
class FakeEl {
  constructor(tag = 'div') {
    this.tagName = String(tag).toUpperCase();
    this.children = new Map();
    this.value = '';
    this.textContent = '';
    this._innerHTML = '';
    this.hidden = false;
    this.tabIndex = 0;
    this.dataset = {};
    this.style = {};
    this._attrs = new Map();
    this._handlers = new Map();
    const set = new Set();
    this.classList = {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (c, force) => { if (force === undefined) { set.has(c) ? set.delete(c) : set.add(c); } else if (force) set.add(c); else set.delete(c); },
      contains: (c) => set.has(c),
    };
  }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(v) { this._innerHTML = String(v); }
  querySelector(sel) {
    if (!this.children.has(sel)) this.children.set(sel, new FakeEl('div'));
    return this.children.get(sel);
  }
  querySelectorAll() { return []; }
  setAttribute(k, v) { this._attrs.set(k, String(v)); }
  getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
  removeAttribute(k) { this._attrs.delete(k); }
  addEventListener(type, fn) {
    if (!this._handlers.has(type)) this._handlers.set(type, []);
    this._handlers.get(type).push(fn);
  }
  removeEventListener() {}
  appendChild(c) { return c; }
  focus() {}
  blur() {}
  dispatch(type, ev = {}) {
    const e = { target: this, preventDefault() {}, stopPropagation() {}, ...ev };
    (this._handlers.get(type) || []).forEach((f) => f(e));
  }
  closest() { return null; }
}

const registry = new Map();
function bySel(sel) {
  if (!registry.has(sel)) registry.set(sel, new FakeEl('div'));
  return registry.get(sel);
}
const docHandlers = new Map();
const winHandlers = new Map();
const store = new Map();

const documentFake = {
  querySelector: bySel,
  querySelectorAll: () => [],
  createElement: (t) => new FakeEl(t),
  addEventListener(type, fn) {
    if (!docHandlers.has(type)) docHandlers.set(type, []);
    docHandlers.get(type).push(fn);
  },
  removeEventListener() {},
  body: new FakeEl('body'),
  documentElement: new FakeEl('html'),
};

const sandbox = {
  document: documentFake,
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
  navigator: { userAgent: '' },
  location: { hash: '' },
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  addEventListener(type, fn) {
    if (!winHandlers.has(type)) winHandlers.set(type, []);
    winHandlers.get(type).push(fn);
  },
  removeEventListener() {},
  console,
  setTimeout,
  clearTimeout,
  clearInterval,
  setInterval,
  alert() {},
  confirm: () => true,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;

const ctx = vm.createContext(sandbox);
const apiCode = ';globalThis.__smoke = { parseIS, parseMM, runIS, runMM, runCalc, runArea, saveHist, renderHist, shareLine, setOp, setMode, fmtIS, getLast: () => last, getHist: () => hist, calc, area };';
vm.runInContext(productionJs + apiCode, ctx, { filename: 'index.html:inline-script' });
const S = sandbox.__smoke;
assert.ok(S, 'inline script did not expose __smoke (load failed?)');

/* ---------------- helpers ---------------- */
const el = (sel) => bySel(sel);
function bladeEl(panel) { return el('#bl-' + panel); }
function decodeEnt(s) {
  return String(s ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&rarr;/g, '→')
    .replace(/&amp;/g, '&');
}
function bladeText(panel) {
  const raw = bladeEl(panel).querySelector('.blade-main').innerHTML;
  return raw.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'");
}
function phText(panel) { return bladeEl(panel).querySelector('.ph').textContent; }
// Strict structure readout: exact text of each span the blade can render.
function bladeParts(panel) {
  const raw = bladeEl(panel).querySelector('.blade-main').innerHTML;
  const grab = (cls) => {
    const mm = new RegExp('<span class="' + cls + '">([^<]*)</span>').exec(raw);
    return mm ? decodeEnt(mm[1]) : null;
  };
  return { raw, num: grab('num'), unit: grab('unit'), exact: grab('exact'), sub: grab('subnum'), err: grab('errtxt') };
}
function assertResult(panel, num, unit, exact) {
  const p = bladeParts(panel);
  assert.equal(p.num, num, 'num mismatch: ' + p.raw);
  assert.equal(p.unit, unit, 'unit mismatch: ' + p.raw);
  assert.equal(p.exact, exact, 'exact mismatch: ' + p.raw);
  assert.equal(p.err, null, 'unexpected error span: ' + p.raw);
}
function assertError(panel, err) {
  const p = bladeParts(panel);
  assert.equal(p.err, err, 'err mismatch: ' + p.raw);
  assert.equal(p.num, null, 'error blade must have no num: ' + p.raw);
  assert.equal(p.exact, null, 'error blade must have no exact: ' + p.raw);
}
function assertBlank(panel) {
  const p = bladeParts(panel);
  assert.equal(p.num, null, 'blank blade must have no num: ' + p.raw);
  assert.equal(p.unit, null, 'blank blade must have no unit: ' + p.raw);
  assert.equal(p.exact, null, 'blank blade must have no exact: ' + p.raw);
  assert.equal(p.err, null, 'blank blade must have no err: ' + p.raw);
  assert.equal(p.raw, '');
}

function reset() {
  for (const sel of ['#in-is', '#in-mm', '#c-0', '#c-1', '#a-L', '#a-W']) el(sel).value = '';
  S.calc.mode = 'is'; S.calc.op = '+'; S.calc.vals = { is: ['', ''], mm: ['', ''] };
  S.area.mode = 'is'; S.area.vals = { is: ['', ''], mm: ['', ''] };
  S.setMode('calc', S.calc, 'is');
  S.setMode('area', S.area, 'is');
  S.getHist().length = 0;
  S.renderHist();
  el('#in-is').value = ''; el('#in-mm').value = '';
  el('#c-0').value = ''; el('#c-1').value = '';
  el('#a-L').value = ''; el('#a-W').value = '';
  S.runIS(); S.runMM(); S.runCalc(); S.runArea();
}

function runIs(v) { reset(); el('#in-is').value = v; S.runIS(); return bladeText('is'); }
function runMm(v) { reset(); el('#in-mm').value = v; S.runMM(); return bladeText('mm'); }
function runCalc(a, b, op = '+', mode = 'is') {
  reset();
  if (mode !== S.calc.mode) S.setMode('calc', S.calc, mode);
  el('#c-0').value = a; el('#c-1').value = b;
  S.calc.vals[S.calc.mode] = [a, b];
  S.setOp(op);
  return bladeText('calc');
}
function runArea(l, w, mode = 'is') {
  reset();
  if (mode !== S.area.mode) S.setMode('area', S.area, mode);
  el('#a-L').value = l; el('#a-W').value = w;
  S.area.vals[S.area.mode] = [l, w];
  S.runArea();
  return bladeText('area');
}

/* ---------------- Inch -> MM: valid ---------------- */
test('IS 36"5 -> 930 (Exact 930.275)', () => {
  const t = runIs('36"5');
  assertResult('is', '930', 'mm', 'Exact 930.275 mm');
  assert.ok(t.includes('Exact 930.275 mm'), t);
});
test('IS 27"4 -> 699 (Exact 698.5)', () => {
  runIs('27"4');
  assertResult('is', '699', 'mm', 'Exact 698.5 mm');
});
test('IS 27.4 decimal -> 696 (Exact 695.96), alag value hai', () => {
  runIs('27.4');
  assertResult('is', '696', 'mm', 'Exact 695.96 mm');
  assert.equal(el('#nudge-is').hidden, false);
  assert.ok(el('#nudge-is').innerHTML.includes('27&quot;4'));
});
test('IS 27,5 decimal comma -> 699', () => {
  runIs('27,5');
  assertResult('is', '699', 'mm', 'Exact 698.5 mm');
});
test('IS 24 1/2 fraction -> 622', () => {
  runIs('24 1/2');
  assertResult('is', '622', 'mm', 'Exact 622.3 mm');
});
test('IS 3/4 fraction -> 19 (Exact 19.05)', () => {
  runIs('3/4');
  assertResult('is', '19', 'mm', 'Exact 19.05 mm');
});
test('IS 5/8 fraction -> 16 (Exact 15.875)', () => {
  runIs('5/8');
  assertResult('is', '16', 'mm', 'Exact 15.875 mm');
});
test('IS half soot 36"5.5 -> 932 (Exact 931.8625)', () => {
  runIs('36"5.5');
  assertResult('is', '932', 'mm', 'Exact 931.8625 mm');
});
test('IS half soot 10"1.5 -> 259 (Exact 258.7625)', () => {
  runIs('10"1.5');
  assertResult('is', '259', 'mm', 'Exact 258.7625 mm');
});
test('IS 100" -> 2540 exact', () => {
  runIs('100"');
  assertResult('is', '2540', 'mm', 'Exact 2540 mm');
});
test('IS 0 -> 0 mm', () => {
  runIs('0');
  assertResult('is', '0', 'mm', 'Exact 0 mm');
});
test('IS 22"6 -> 578 (Exact 577.85)', () => {
  runIs('22"6');
  assertResult('is', '578', 'mm', 'Exact 577.85 mm');
});
test('IS 0"3 (3 soot) rounding 9.525 -> 10', () => {
  runIs('0"3');
  assertResult('is', '10', 'mm', 'Exact 9.525 mm');
});
test('IS 1"1 -> 29 (Exact 28.575)', () => {
  runIs('1"1');
  assertResult('is', '29', 'mm', 'Exact 28.575 mm');
});

/* ---------------- Inch -> MM: invalid / boundaries ---------------- */
test('IS abc -> error + aria-invalid', () => {
  runIs('abc');
  assertError('is', 'Aise likho: 36 ya 36"5');
  assert.equal(el('#in-is').getAttribute('aria-invalid'), 'true');
});
test('IS 36"8 -> 8 soot = 1 inch + Use 37"', () => {
  runIs('36"8');
  assertError('is', '8 soot = 1 inch.');
  assert.equal(el('#nudge-is').hidden, false);
  assert.ok(el('#nudge-is').innerHTML.includes('Use 37&quot;'));
});
test('IS 36"9 -> 8 soot = 1 inch + Use 37"1', () => {
  runIs('36"9');
  assertError('is', '8 soot = 1 inch.');
  assert.ok(el('#nudge-is').innerHTML.includes('Use 37&quot;1'));
});
test('IS 36 5 (space) -> safe nudge, auto-convert nahi', () => {
  runIs('36 5');
  assertError('is', '36 5 clear nahi hai. Decimal inch ke liye point lagao, jaise 36.6.');
  assert.equal(el('#nudge-is').hidden, false);
  assert.ok(el('#nudge-is').innerHTML.includes('Use 36&quot;5'));
});
test('IS 36-5 (hyphen) -> safe nudge, auto-convert nahi', () => {
  runIs('36-5');
  assertError('is', '36-5 clear nahi hai. Decimal inch ke liye point lagao, jaise 36.6.');
  assert.ok(el('#nudge-is').innerHTML.includes('Use 36&quot;5'));
});
test('IS 12 4 5 (3 hisse) -> spaces wala error, nudge nahi', () => {
  runIs('12 4 5');
  assertError('is', 'Spaces ke saath clear nahi hai. Ek hi number likho, jaise 36"5.');
  assert.equal(el('#nudge-is').hidden, true);
});
test('IS 1/0 -> neeche zero error', () => {
  runIs('1/0');
  assertError('is', 'Neeche zero nahi ho sakta.');
});
test('IS 3/5 -> fraction soot mein nahi aata', () => {
  runIs('3/5');
  assertError('is', 'Yeh fraction soot mein nahi aata. 1/8 ke hisaab se likho, jaise 1/2, 3/4, 5/8.');
});
test('IS 10"1.25 -> soot poora ya .5 error', () => {
  runIs('10"1.25');
  assertError('is', 'Soot poora ya .5 hi chalta hai, jaise 4 ya 4.5.');
});
test('IS 1000001" -> number bahut bada', () => {
  runIs('1000001"');
  assertError('is', 'Number bahut bada hai');
});

/* ---------------- MM -> Inch ---------------- */
test('MM 1200 -> 47"2 (Exact 47.2441 in)', () => {
  runMm('1200');
  assertResult('mm', '47"2', null, 'Exact 47.2441 in');
});
test('MM 258 -> 10"1 (Exact 10.1575 in)', () => {
  runMm('258');
  assertResult('mm', '10"1', null, 'Exact 10.1575 in');
});
test('MM 3.175 -> 0"1 (Exact 0.125 in)', () => {
  runMm('3.175');
  assertResult('mm', '0"1', null, 'Exact 0.125 in');
});
test('MM 1 -> 0" nearest (Exact 0.0394 in)', () => {
  runMm('1');
  assertResult('mm', '0"', null, 'Exact 0.0394 in');
});
test('MM 1,200 thousands comma -> 47"2', () => {
  runMm('1,200');
  assertResult('mm', '47"2', null, 'Exact 47.2441 in');
});
test('MM 12 -> 0"4 nearest (Exact 0.4724 in)', () => {
  runMm('12');
  assertResult('mm', '0"4', null, 'Exact 0.4724 in');
});
test('MM 14 -> 0"4 nearest (Exact 0.5512 in)', () => {
  runMm('14');
  assertResult('mm', '0"4', null, 'Exact 0.5512 in');
});
test('MM 0 -> zero se bada error', () => {
  runMm('0');
  assertError('mm', 'Zero se bada number likho');
  assert.equal(el('#in-mm').getAttribute('aria-invalid'), 'true');
});
test('MM abc -> sirf number error', () => {
  runMm('abc');
  assertError('mm', 'Sirf number likho, jaise 1200');
});
test('MM sirf "mm" -> blank example, crash nahi', () => {
  const t = runMm('mm');
  assert.equal(t, '');
  assertBlank('mm');
  assert.ok(phText('mm').includes('Example:'), phText('mm'));
});

/* ---------------- Plus / Minus ---------------- */
test('CALC IS 12"4 + 8"6 = 21"2', () => {
  runCalc('12"4', '8"6', '+', 'is');
  assertResult('calc', '21"2', null, null);
  assert.equal(el('#how-calc').textContent, '170 soot = 21"2 = 539.75 mm exact → 540 mm rounded');
});
test('CALC IS 24"4 - 12"2 = 12"2', () => {
  runCalc('24"4', '12"2', '-', 'is');
  assertResult('calc', '12"2', null, null);
});
test('CALC IS carry 12"7 + 0"1 = 13"', () => {
  runCalc('12"7', '0"1', '+', 'is');
  assertResult('calc', '13"', null, null);
});
test('CALC IS equal minus = 0"', () => {
  runCalc('12"4', '12"4', '-', 'is');
  assertResult('calc', '0"', null, null);
});
test('CALC IS negative -> error + Size 2 aria-invalid', () => {
  runCalc('12"2', '24"4', '-', 'is');
  assertError('calc', 'Result minus aa raha hai. Bada size pehle likho.');
  assert.equal(el('#c-1').getAttribute('aria-invalid'), 'true');
});
test('CALC MM 900 + 1200 = 2100 mm', () => {
  runCalc('900', '1200', '+', 'mm');
  assertResult('calc', '2100', 'mm', null);
});
test('CALC MM crash regression: "mm" pehle size me -> blank, no throw', () => {
  const t = runCalc('mm', '1200', '+', 'mm');
  assert.equal(t, '');
  assertBlank('calc');
  assert.ok(phText('calc').includes('Example:'), phText('calc'));
  assert.equal(S.getLast().calc, null);
});
test('CALC MM crash regression: "mm" dusre size me -> blank, no throw', () => {
  const t = runCalc('1200', 'mm', '+', 'mm');
  assert.equal(t, '');
  assertBlank('calc');
  assert.ok(phText('calc').includes('Example:'), phText('calc'));
  assert.equal(S.getLast().calc, null);
});
test('CALC MM 1 200 merge ab bhi chalta hai -> 1500', () => {
  runCalc('1 200', '300', '+', 'mm');
  assertResult('calc', '1500', 'mm', null);
});
test('CALC IS 12 4 5 -> spaces wala error (Size 1)', () => {
  runCalc('12 4 5', '69', '+', 'is');
  assertError('calc', 'Size 1: Spaces ke saath clear nahi hai. Ek hi number likho, jaise 36"5.');
});
test('CALC swap button values badal deta hai', () => {
  reset();
  el('#c-0').value = '36'; el('#c-1').value = '69';
  S.calc.vals.is = ['36', '69'];
  S.runCalc();
  el('#swapCalc').dispatch('click');
  assert.equal(el('#c-0').value, '69');
  assert.equal(el('#c-1').value, '36');
  assertResult('calc', '105"', null, null);
});

/* ---------------- Area ---------------- */
test('AREA IS 36" x 48" = 12 sq ft (1.115 sq m)', () => {
  runArea('36"', '48"', 'is');
  const p = bladeParts('area');
  assert.equal(p.num, '12');
  assert.equal(p.unit, 'sq ft');
  assert.equal(p.sub, '1.115 sq m');
  assert.equal(p.exact, null);
  assert.equal(p.err, null);
});
test('AREA MM 1200 x 1500 = 19.38 sq ft (1.8 sq m)', () => {
  runArea('1200', '1500', 'mm');
  const p = bladeParts('area');
  assert.equal(p.num, '19.38');
  assert.equal(p.unit, 'sq ft');
  assert.equal(p.sub, '1.8 sq m');
  assert.equal(p.err, null);
});
test('AREA 12" x 12" = 1 sq ft', () => {
  runArea('12"', '12"', 'is');
  const p = bladeParts('area');
  assert.equal(p.num, '1');
  assert.equal(p.unit, 'sq ft');
  assert.equal(p.sub, '0.093 sq m');
  assert.equal(p.err, null);
});
test('AREA fraction 24 1/2 x 48" = 8.17 sq ft', () => {
  runArea('24 1/2', '48"', 'is');
  const p = bladeParts('area');
  assert.equal(p.num, '8.17');
  assert.equal(p.unit, 'sq ft');
  assert.equal(p.sub, '0.759 sq m');
  assert.equal(p.err, null);
});
test('AREA zero length -> error + aria-invalid', () => {
  runArea('0', '48"', 'is');
  assertError('area', 'Size zero se bada likho');
  assert.equal(el('#a-L').getAttribute('aria-invalid'), 'true');
});
test('AREA MM crash regression: "mm" length me -> blank, no throw', () => {
  const t = runArea('mm', '1500', 'mm');
  assert.equal(t, '');
  assertBlank('area');
  assert.ok(phText('area').includes('Example:'), phText('area'));
  assert.equal(S.getLast().area, null);
});
test('AREA MM crash regression: "mm" width me -> blank, no throw', () => {
  const t = runArea('1200', 'mm', 'mm');
  assert.equal(t, '');
  assertBlank('area');
  assert.ok(phText('area').includes('Example:'), phText('area'));
  assert.equal(S.getLast().area, null);
});

/* ---------------- History + Share line + Clear ---------------- */
test('HISTORY save + arrow render + duplicate rokta hai', () => {
  reset();
  const entry = { input: '36"5', result: '930 mm', tab: 'is', vals: ['36"5'] };
  S.saveHist(entry);
  S.saveHist(entry);
  assert.equal(S.getHist().length, 1);
  const rawHtml = el('#histList').innerHTML;
  const decoded = decodeEnt(rawHtml);
  const rendered = decoded.replace(/<[^>]*>/g, '');
  // Rendered output must be exactly input, then arrow, then result — in that order.
  assert.equal(rendered, '36"5→930 mm');
  assert.ok(rendered.indexOf('→') > rendered.indexOf('36"5'), rendered);
  assert.ok(rendered.indexOf('930 mm') > rendered.indexOf('→'), rendered);
  // Structure: arrow span exists and is hidden from screen readers.
  assert.ok(decoded.includes('class="h-arr"'), decoded.slice(0, 300));
  assert.ok(decoded.includes('aria-hidden="true"'), decoded.slice(0, 300));
});
test('SHARE line exact ke saath', () => {
  const s = S.shareLine({ input: '36"5', result: '930 mm', exact: 'Exact 930.275 mm' });
  assert.equal(s, '36"5 = 930 mm (Exact 930.275 mm) — Inch & Soot Converter');
});
test('SHARE line exact ke bina', () => {
  const s = S.shareLine({ input: '36 + 69', result: '105"' });
  assert.equal(s, '36 + 69 = 105" — Inch & Soot Converter');
});
test('CLEAR (calc) delegated handler values khaali kar deta hai', () => {
  runCalc('36', '69', '+', 'is');
  assert.equal(el('#c-0').value, '36');
  const fakeTarget = {
    closest: (sel) => (sel === '[data-clear]' ? { dataset: { clear: 'calc' } } : null),
  };
  (docHandlers.get('click') || []).forEach((f) => f({ target: fakeTarget, preventDefault() {}, stopPropagation() {} }));
  assert.equal(el('#c-0').value, '');
  assert.equal(el('#c-1').value, '');
  assert.equal(bladeText('calc'), '');
  assertBlank('calc');
  assert.equal(bladeEl('calc').querySelector('.copy').textContent, '');
});
