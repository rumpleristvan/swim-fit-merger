import './style.css';
import { parseFit, type FitFile } from '../fit/fit';
import { describe, mergeSwim, type FileSummary, type MergeReport } from '../merge/merge';
import { drawChart } from './chart';
import { readExport } from '../health/read';
import type { ScanResult, Workout } from '../health/export';
import { buildHeartRateFit, buildWatchFit, coversSwim, externalHeartRate, findSwim, swimScanOptions, swimWindow } from '../health/watchSwim';

type Slot = 'watch' | 'polar';
interface Loaded { name: string; bytes: Uint8Array; d: FileSummary }

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const state: { watch: Loaded | null; polar: Loaded | null; result: { bytes: Uint8Array; report: MergeReport; back: FitFile } | null; fname: string } =
  { watch: null, polar: null, result: null, fname: '' };

/** Apple Health export used in place of the Watch FIT. */
interface Health { file: File; scan: ScanResult; swims: Workout[]; swim: Workout | null }
let health: Health | null = null;
const RECENT_DAYS = 60;  // without an H10 file, samples of swims this recent are read first

const pad = (n: number) => String(n).padStart(2, '0');
const fmtDur = (s: number) => {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
  return h ? `${h}:${pad(m)}:${pad(x)}` : `${m}:${pad(x)}`;
};
const local = (u: number) => new Date(u * 1000);
const fmtClock = (u: number) => { const d = local(u); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fmtDate = (u: number) => { const d = local(u); return `${d.getFullYear()}. ${pad(d.getMonth() + 1)}. ${pad(d.getDate())}.`; };
const isoDate = (u: number) => { const d = local(u); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtM = (m: number) => m.toLocaleString('hu-HU', { maximumFractionDigits: 0 }) + ' m';

function showErr(el: HTMLElement, msg: string) { el.textContent = msg; el.style.display = msg ? 'block' : 'none'; }

async function loadFile(file: File): Promise<Loaded> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return { name: file.name, bytes, d: describe(parseFit(bytes)) };
}

function slotText(f: Loaded): string {
  const d = f.d;
  const span = `${fmtDate(d.start)} ${fmtClock(d.start)}–${fmtClock(d.end)}`;
  return d.role === 'watch'
    ? `${f.name}\n${span} · ${fmtM(d.distance ?? 0)} · ${d.laps} szakasz`
    : `${f.name}\n${span} · ${d.hrSamples} pulzusminta`;
}

const exportHr = () => (health?.swim ? externalHeartRate(health.swim, health.scan) : null);

function healthText(h: Health): string {
  const w = h.swim;
  if (!w) return `${h.file.name}\nAz exportban nincs úszás.`;
  const u = w.start / 1000;
  return `${h.file.name}\nÚszás: ${fmtDate(u)} ${fmtClock(u)}–${fmtClock(w.end / 1000)} · ${h.swims.length} úszás az exportban`;
}

function render() {
  for (const k of ['watch', 'polar'] as Slot[]) {
    const f = state[k], info = $('info-' + k);
    info.textContent = f ? slotText(f) : 'Koppints ide, vagy húzd ide a fájlt.';
    info.style.whiteSpace = 'pre-line';
    $('slot-' + k).classList.toggle('ready', !!f);
  }
  const hr = exportHr();
  if (health) {
    $('info-watch').textContent = healthText(health);
    $('slot-watch').classList.toggle('ready', !!health.swim);
    if (!state.polar && hr) {
      $('info-polar').textContent = `Nem kötelező: az exportban van pulzus ehhez az úszáshoz (${hr.source}).`;
      $('slot-polar').classList.add('ready');
    }
  }
  const watchReady = health ? !!health.swim : !!state.watch;
  const polarReady = !!state.polar || (!!health && !!hr);
  $<HTMLButtonElement>('go').disabled = !(watchReady && polarReady);
  $('status').textContent = watchReady && polarReady ? ''
    : health?.swim ? 'Ehhez az úszáshoz nincs pulzus az exportban: add meg a H10-fájlt.' : 'Mindkét fájl kell.';
}

const isHealthExport = (file: File) => /\.(zip|xml)$/i.test(file.name);

async function accept(files: File[]) {
  showErr($('err'), '');
  // The H10 file first: its time picks the swim from the export.
  files = [...files].sort((a, b) => Number(isHealthExport(a)) - Number(isHealthExport(b)));
  for (const file of files) {
    try {
      if (isHealthExport(file)) { await loadHealth(file); continue; }
      const f = await loadFile(file);
      if (f.d.role === 'unknown') throw new Error(`${file.name}: nem ismerhető fel sem Watch-úszásként, sem H10-pulzusfelvételként.`);
      state[f.d.role] = f;
      if (f.d.role === 'watch') health = null;  // a Watch FIT replaces the export
      if (f.d.role === 'polar' && health) await pickSwimForPolar();
    } catch (e) { showErr($('err'), e instanceof Error ? e.message : String(e)); }
  }
  state.result = null;
  $('result').style.display = 'none';
  render();
}

// ---- Apple Health export ----

/** Reads the export: swims, and the samples needed in the given window (Unix ms). */
async function scanExport(file: File, from: number, to: number): Promise<ScanResult> {
  const info = $('info-watch');
  info.textContent = `${file.name}\nOlvasás…`;
  return readExport(file, { ...swimScanOptions(0, 0), from, to }, (read, total) => {
    info.textContent = `${file.name}\nOlvasás: ${Math.round((read / total) * 100)}%`;
  });
}

/** Around the H10 recording if there is one, otherwise the recent swims. */
function scanWindow(): [number, number] {
  const p = state.polar?.d;
  if (p) { const o = swimScanOptions(p.start, p.end); return [o.from, o.to]; }
  return [Date.now() - RECENT_DAYS * 86400_000, Date.now()];
}

/** Reads the samples of a swim that is outside the window read so far. */
async function ensureSamples(h: Health, w: Workout): Promise<void> {
  if (coversSwim(h.scan, w)) return;
  const { from, to } = swimWindow(w);
  h.scan = await scanExport(h.file, from, to);
}

async function loadHealth(file: File): Promise<void> {
  state.watch = null;
  health = null;
  const scan = await scanExport(file, ...scanWindow());
  const swims = scan.workouts.filter(w => w.activity === 'HKWorkoutActivityTypeSwimming').sort((a, b) => b.start - a.start);
  const h: Health = { file, scan, swims, swim: null };
  if (state.polar) h.swim = findSwim(scan, state.polar.d.start, state.polar.d.end);
  else if (swims[0]) { await ensureSamples(h, swims[0]); h.swim = swims[0]; }
  health = h;
  if (state.polar && !h.swim) throw new Error('Az exportban nincs úszás a H10-felvétel idején.');
  fillSwimPicker();
}

/** The H10 file arrived after the export: read the export again around its time. */
async function pickSwimForPolar(): Promise<void> {
  const h = health!;
  h.scan = await scanExport(h.file, ...scanWindow());
  h.swim = findSwim(h.scan, state.polar!.d.start, state.polar!.d.end);
  if (!h.swim) throw new Error('Az exportban nincs úszás a H10-felvétel idején.');
  fillSwimPicker();
}

function fillSwimPicker(): void {
  const h = health!, select = $<HTMLSelectElement>('swim');
  select.innerHTML = h.swims.map((w, i) => {
    const u = w.start / 1000;
    const m = w.stats.HKQuantityTypeIdentifierDistanceSwimming?.sum;
    return `<option value="${i}">${fmtDate(u)} ${fmtClock(u)} · ${fmtDur(w.durationS)}${m ? ' · ' + fmtM(m) : ''}</option>`;
  }).join('');
  select.value = String(h.swim ? h.swims.indexOf(h.swim) : 0);
  $('pick').hidden = h.swims.length < 2 || !!state.polar;
}

$('swim').addEventListener('change', async () => {
  const h = health!, select = $<HTMLSelectElement>('swim'), w = h.swims[Number(select.value)];
  showErr($('err'), '');
  // No second choice or merge while the samples of this swim are being read.
  select.disabled = true;
  $<HTMLButtonElement>('go').disabled = true;
  try {
    await ensureSamples(h, w);
    h.swim = w;
  } catch (e) { showErr($('err'), e instanceof Error ? e.message : String(e)); }
  select.disabled = false;
  state.result = null;
  $('result').style.display = 'none';
  render();
});

for (const k of ['watch', 'polar'] as Slot[]) {
  const slot = $('slot-' + k), inp = $<HTMLInputElement>('in-' + k);
  inp.addEventListener('change', () => { accept([...(inp.files ?? [])]); inp.value = ''; });
  slot.addEventListener('dragover', e => { e.preventDefault(); slot.classList.add('drag'); });
  slot.addEventListener('dragleave', () => slot.classList.remove('drag'));
  slot.addEventListener('drop', e => {
    e.preventDefault(); e.stopPropagation(); slot.classList.remove('drag');
    accept([...(e.dataTransfer?.files ?? [])]);
  });
}
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files.length) accept([...e.dataTransfer.files]); });

$('go').addEventListener('click', () => {
  showErr($('err'), '');
  try {
    let watchBytes: Uint8Array, polarBytes: Uint8Array;
    if (health?.swim) {
      watchBytes = buildWatchFit(health.swim, health.scan);
      const hr = exportHr();
      if (state.polar) polarBytes = state.polar.bytes;
      else if (hr) polarBytes = buildHeartRateFit(hr.samples);
      else return;
    } else if (state.watch && state.polar) {
      watchBytes = state.watch.bytes;
      polarBytes = state.polar.bytes;
    } else return;
    const r = mergeSwim(watchBytes, polarBytes, {
      keepShort: $<HTMLInputElement>('opt-keep').checked,
      shortS: Math.max(5, Math.min(30, +$<HTMLInputElement>('opt-short').value || 15)),
      minFrac: Math.max(0.3, Math.min(0.9, (+$<HTMLInputElement>('opt-frac').value || 60) / 100)),
    });
    state.result = { ...r, back: parseFit(r.bytes) }; // read back: CRC + structure
    showResult();
  } catch (e) { showErr($('err'), e instanceof Error ? e.message : String(e)); }
});

function showResult() {
  const r = state.result!.report;
  $('r-title').textContent = `Úszás, ${fmtDate(r.start)} ${fmtClock(r.start)}`;
  $('k-dist').textContent = fmtM(r.outDistance);
  $('k-time').textContent = fmtDur(r.end - r.start);
  $('k-hr').textContent = `${r.hrAvg} / ${r.hrMax}`;
  $('k-n').textContent = (r.records - r.hrMissing).toLocaleString('hu-HU');

  const notes: [string, string][] = [];
  const ok = (t: string) => notes.push(['ok', t]), warn = (t: string) => notes.push(['warn', t]);
  ok(`A kész fájl visszaolvasva, CRC rendben. ${r.laps} szakasz és az összes esemény változatlan.`);
  if (health) ok(state.polar
    ? 'Táv, hosszok és pihenők az Egészség-exportból, pulzus a H10-fájlból.'
    : `Táv, hosszok és pihenők az Egészség-exportból, pulzus szintén onnan (${exportHr()?.source}), H10-fájl nélkül.`);
  const lateBy = Math.max(0, r.polarStart - r.start), earlyBy = Math.max(0, r.end - r.polarEnd);
  const recorded = `A H10 ${fmtClock(r.polarStart)}–${fmtClock(r.polarEnd)} között rögzített`;
  if (!lateBy && !earlyBy) ok(`${recorded}, így lefedi a teljes úszást (${fmtClock(r.start)}–${fmtClock(r.end)}).`);
  else warn(`${recorded}, így nem fedi le a teljes úszást: ${[lateBy && `az elejéről ${lateBy} mp`, earlyBy && `a végéről ${earlyBy} mp`].filter(Boolean).join(', ')} hiányzik.`);
  if (r.clock && r.clock.zero) {
    const z = r.clock.zero;
    // a likely offset is already among r.warnings
    if (!(Math.abs(r.clock.best.lag) > 9 && r.clock.best.r - z.r > 0.05))
      ok(`Óraszinkron: a Watch csuklós pulzusa és a H10 eltolás nélkül egyezik (r = ${z.r.toFixed(2)}, átlagos eltérés ${z.mad.toFixed(1)} bpm).`);
  }
  ok(`${r.pauses} pihenő (összesen ${fmtDur(r.pauseSeconds)})${r.pool ? `, tipikus hosszidő ${r.medianLength} mp` : ''}.`);
  if (!r.pool) ok('Nyílt vízi úszás: a távolságpontok nem medencehosszok, ezért a táv változatlan maradt.');
  for (const p of r.pauseOverrides)
    warn(`A ${fmtDur(p.lengthEnd)}-nál véget érő hossznál a Watch pihenőt jelzett, így csak ${p.watchSwim} mp úszás maradt volna. Valódi hossznak vettem (${p.used} mp úszás), pl. deszkás lábtempó.`);
  const keep = $<HTMLInputElement>('opt-keep').checked;
  for (const s of r.shortLengths)
    warn(`${fmtDur(s.start)}–${fmtDur(s.end)}: ${s.m} m „hossz” ${s.end - s.start} mp alatt – elrugaszkodás. ${keep ? 'Megtartva a távban.' : 'Kivéve a távból.'}`);
  if (r.removedM) warn(`A Watch össztávja ${fmtM(r.watchDistance)}, a kész fájlé ${fmtM(r.outDistance)}.`);
  for (const w of r.warnings) warn(w);

  const ul = $('notes');
  ul.innerHTML = '';
  for (const [c, t] of notes) { const li = document.createElement('li'); li.className = c; li.textContent = t; ul.appendChild(li); }

  state.fname = `Uszas_${isoDate(r.start)}_AppleWatch_PolarH10.fit`;
  $('fname').textContent = state.fname;
  $('share').hidden = !canShareFile();
  showErr($('save-err'), '');
  $('result').style.display = 'block';
  redraw();
  $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const svg = document.getElementById('chart') as unknown as SVGSVGElement;
const redraw = () => { if (state.result) drawChart(svg, state.result.back); };
const chartObserver = new ResizeObserver(redraw);
chartObserver.observe(svg);

// ---- saving ----
const fitFile = () => new File([state.result!.bytes.slice()], state.fname, { type: 'application/octet-stream' });
function canShareFile(): boolean {
  try { return !!navigator.canShare && !!state.result && navigator.canShare({ files: [fitFile()] }); } catch { return false; }
}
$('save').addEventListener('click', () => {
  if (!state.result) return;
  const url = URL.createObjectURL(new Blob([state.result.bytes.slice()], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url; a.download = state.fname;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
});
$('share').addEventListener('click', async () => {
  if (!state.result) return;
  showErr($('save-err'), '');
  try { await navigator.share({ files: [fitFile()], title: state.fname }); }
  catch (e) { if (!(e instanceof DOMException && e.name === 'AbortError')) showErr($('save-err'), 'A megosztás nem sikerült: ' + String(e)); }
});

// ---- PWA ----
const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
if (isIos && !standalone) $('install').classList.add('show');
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => { /* offline support is optional */ });
}

render();
