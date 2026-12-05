import './style.css';
import { parseFit, type FitFile } from '../fit/fit';
import { describe, mergeSwim, type FileSummary, type MergeReport } from '../merge/merge';
import { drawChart } from './chart';

type Slot = 'watch' | 'polar';
interface Loaded { name: string; bytes: Uint8Array; d: FileSummary }

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const state: { watch: Loaded | null; polar: Loaded | null; result: { bytes: Uint8Array; report: MergeReport; back: FitFile } | null; fname: string } =
  { watch: null, polar: null, result: null, fname: '' };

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

function render() {
  for (const k of ['watch', 'polar'] as Slot[]) {
    const f = state[k], info = $('info-' + k);
    info.textContent = f ? slotText(f) : 'Koppints ide, vagy húzd ide a fájlt.';
    info.style.whiteSpace = 'pre-line';
    $('slot-' + k).classList.toggle('ready', !!f);
  }
  $<HTMLButtonElement>('go').disabled = !(state.watch && state.polar);
  $('status').textContent = state.watch && state.polar ? '' : 'Mindkét fájl kell.';
}

async function accept(files: File[]) {
  showErr($('err'), '');
  for (const file of files) {
    try {
      const f = await loadFile(file);
      if (f.d.role === 'unknown') throw new Error(`${file.name}: nem ismerhető fel sem Watch-úszásként, sem H10-pulzusfelvételként.`);
      state[f.d.role] = f;
    } catch (e) { showErr($('err'), e instanceof Error ? e.message : String(e)); }
  }
  state.result = null;
  $('result').style.display = 'none';
  render();
}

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
  if (!state.watch || !state.polar) return;
  try {
    const r = mergeSwim(state.watch.bytes, state.polar.bytes, {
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
  ok(`A H10 ${fmtClock(r.polarStart)}–${fmtClock(r.polarEnd)} között rögzített, így lefedi a teljes úszást (${fmtClock(r.start)}–${fmtClock(r.end)}).`);
  if (r.clock && r.clock.zero) {
    const z = r.clock.zero;
    if (Math.abs(r.clock.best.lag) > 9 && r.clock.best.r - z.r > 0.05)
      warn(`Óraszinkron: eltolással jobb az egyezés (${r.clock.best.lag} mp). Ellenőrizd az órák idejét.`);
    else ok(`Óraszinkron: a Watch csuklós pulzusa és a H10 eltolás nélkül egyezik (r = ${z.r.toFixed(2)}, átlagos eltérés ${z.mad.toFixed(1)} bpm).`);
  }
  ok(`${r.pauses} pihenő (összesen ${fmtDur(r.pauseSeconds)}), tipikus hosszidő ${r.medianLength} mp.`);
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
