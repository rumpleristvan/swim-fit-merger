import { MSG, dataMessages, type FitFile } from '../fit/fit';

/** Draw distance (area), H10 heart rate (line) and rests (shaded) of a merged file. */
export function drawChart(svg: SVGSVGElement, file: FitFile): void {
  const recs = dataMessages(file.msgs, MSG.RECORD);
  const W = svg.clientWidth, H = svg.clientHeight;
  if (!W || !H || recs.length < 2) return;
  const small = W < 520, L = small ? 30 : 40, R = small ? 30 : 44, T = 12, B = 26;
  const t0 = recs[0].vals[253], t1 = recs[recs.length - 1].vals[253];
  const dMax = Math.max(...recs.map(m => m.vals[5])) / 100 || 1;
  const hrs = recs.map(m => m.vals[3]).filter(h => h && h !== 255);
  const hMin = Math.floor((Math.min(...hrs) - 5) / 10) * 10, hMax = Math.ceil((Math.max(...hrs) + 5) / 10) * 10;
  const x = (t: number) => L + (t - t0) / (t1 - t0) * (W - L - R);
  const yd = (d: number) => H - B - d / dMax * (H - B - T);
  const yh = (h: number) => H - B - (h - hMin) / (hMax - hMin) * (H - B - T);
  const step = Math.max(1, Math.floor(recs.length / (W * 1.5)));

  let area = `M${x(t0)},${H - B}`, line = '', hr = '', rests = '';
  let restStart: number | null = null, prevD = -1;
  recs.forEach((m, i) => {
    const t = m.vals[253], d = m.vals[5] / 100;
    const moving = d > prevD;
    prevD = d;
    if (!moving && restStart === null) restStart = t;
    if ((moving || i === recs.length - 1) && restStart !== null) {
      if (t - restStart > 20)
        rests += `<rect x="${x(restStart).toFixed(1)}" y="${T}" width="${(x(t) - x(restStart)).toFixed(1)}" height="${H - B - T}" fill="var(--line)" opacity=".55"/>`;
      restStart = null;
    }
    if (i % step) return;
    const px = x(t).toFixed(1);
    area += `L${px},${yd(d).toFixed(1)}`;
    line += `${line ? 'L' : 'M'}${px},${yd(d).toFixed(1)}`;
    const h = m.vals[3];
    if (h && h !== 255) hr += `${hr ? 'L' : 'M'}${px},${yh(h).toFixed(1)}`;
  });
  area += `L${x(t1)},${H - B}Z`;

  const mins = (t1 - t0) / 60, every = mins > 80 ? 20 : 10;
  let ticks = '';
  for (let mm = 0; mm <= mins; mm += every)
    ticks += `<text x="${x(t0 + mm * 60)}" y="${H - 6}" text-anchor="middle" font-size="12" fill="var(--mute)">${mm}′</text>`;
  const hrTicks = [hMin, Math.round((hMin + hMax) / 2), hMax]
    .map(h => `<text x="${W - R + 6}" y="${yh(h) + 4}" font-size="12" fill="var(--rope)">${h}</text>`).join('');
  const dTicks = [0, dMax / 2, dMax]
    .map(d => `<text x="${L - 6}" y="${yd(d) + 4}" text-anchor="end" font-size="12" fill="var(--water)">${small ? Math.round(d / 100) / 10 + 'k' : Math.round(d)}</text>`).join('');

  svg.innerHTML = `${rests}<path d="${area}" fill="var(--water)" opacity=".22"/>`
    + `<path d="${line}" fill="none" stroke="var(--water)" stroke-width="2"/>`
    + `<path d="${hr}" fill="none" stroke="var(--rope)" stroke-width="1.4" stroke-linejoin="round"/>`
    + ticks + hrTicks + dTicks;
}
