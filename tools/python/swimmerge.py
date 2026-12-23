"""Swim FIT Merger - Apple Watch (Strava 'Export Original') + Polar H10 (Polar Flow FIT export).

Output: Watch structure (file_id, session, laps, events, developer fields) kept;
records rebuilt at 1 Hz with Polar H10 heart rate and Watch distance.
Distance is interpolated inside each pool length over swimming seconds only
(held constant during Watch pauses). Push-off "lengths" (swim time < SHORT_S)
are removed from the distance (records, containing lap, session).
In open water (distance points are GPS samples, not pool lengths) nothing is removed.

usage: python3 swimmerge.py watch.fit polar.fit out.fit [--keep-short] [--short-s 15]
"""
import sys, os, struct, json, bisect, argparse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fitraw import parse, crc16

FIT_EPOCH = 631065600
REC, LAP, SES, EVT = 20, 19, 18, 21
INVALID32 = 0xFFFFFFFF


def encode_def(local, gnum, fields):
    return bytes([0x40 | local, 0, 0]) + struct.pack('<H', gnum) + bytes([len(fields)]) + b''.join(bytes(f) for f in fields)


def encode_def_from(defn, extra):
    h = 0x40 | defn['local'] | (0x20 if defn['devfields'] else 0)
    b = bytes([h, 0, 0]) + struct.pack('<H', defn['gnum']) + bytes([len(defn['fields']) + len(extra)])
    b += b''.join(bytes(f) for f in defn['fields'] + extra)
    if defn['devfields']:
        b += bytes([len(defn['devfields'])]) + b''.join(bytes(f) for f in defn['devfields'])
    return b


def field_off(defn, num):
    off = 1
    for n, sz, bt in defn['fields']:
        if n == num:
            return off
        off += sz
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('watch'); ap.add_argument('polar'); ap.add_argument('out')
    ap.add_argument('--keep-short', action='store_true', help='keep push-off lengths in distance')
    ap.add_argument('--short-s', type=int, default=15)
    ap.add_argument('--max-gap', type=int, default=2)
    ap.add_argument('--min-frac', type=float, default=0.6, help='min believable swim time as fraction of median length time')
    a = ap.parse_args()

    wbuf = open(a.watch, 'rb').read(); pbuf = open(a.polar, 'rb').read()
    if crc16(wbuf) != 0 or crc16(pbuf) != 0:
        sys.exit('input CRC error')
    wh, wm, _ = parse(wbuf); _, pm, _ = parse(pbuf)
    data = lambda msgs, g: [m for m in msgs if m['kind'] == 'data' and m['gnum'] == g]

    # --- Polar HR
    polar = sorted((m['vals'][253], m['vals'][3]) for m in data(pm, REC) if m['vals'].get(3) not in (None, 0, 255))
    pt = [t for t, _ in polar]; hrmap = dict(polar)

    def nearest(t):
        i = bisect.bisect_left(pt, t)
        c = [j for j in (i - 1, i) if 0 <= j < len(pt)]
        if not c: return None
        j = min(c, key=lambda j: (abs(pt[j] - t), pt[j]))
        return polar[j][1] if abs(pt[j] - t) <= a.max_gap else None

    # --- Watch window
    ses = data(wm, SES)[0]; recs = data(wm, REC)
    wstart = ses['vals'][2]
    wend = max(wstart + round(ses['vals'][7] / 1000), max(m['vals'][253] for m in recs))
    if not polar or pt[0] > wstart + 60 or pt[-1] < wend - 60:
        sys.exit('Polar recording does not cover the Watch activity')

    # --- pauses (file order kept within the same second)
    paused, stop = [], None
    for m in data(wm, EVT):
        t, typ = m['vals'][253], m['vals'].get(1)
        if typ in (1, 4, 8, 9) and stop is None: stop = t
        elif typ == 0 and stop is not None: paused.append((stop, t)); stop = None
    ispaused = lambda t: any(x <= t < y for x, y in paused)

    # --- distance points (raw units: cm)
    dpts = sorted({m['vals'][253]: m['vals'][5] for m in recs if m['vals'].get(5) not in (None, INVALID32)}.items())
    short, badpause = [], []
    ivs = [(t1, t2, d2 - d1, sum(1 for t in range(t1, t2) if not ispaused(t))) for (t1, d1), (t2, d2) in zip(dpts, dpts[1:]) if d2 > d1]
    clean = sorted(t2 - t1 for t1, t2, dd, mv in ivs if mv == t2 - t1)
    med = clean[len(clean) // 2] if clean else 35
    plaus = int(a.min_frac * med)   # shortest believable swim time for one length
    # pool: steps typically at least short_s long, and most of them the same distance (within 2 cm)
    mid = lambda v: sorted(v)[len(v) // 2]
    pool = True
    if ivs:
        length = mid([dd for _, _, dd, _ in ivs])
        same = sum(1 for _, _, dd, _ in ivs if abs(dd - length) <= 2)
        pool = mid([t2 - t1 for t1, t2, _, _ in ivs]) >= a.short_s and same * 2 >= len(ivs)
    for t1, t2, dd, mv in ivs if pool else []:
        if t2 - t1 < a.short_s:
            short.append((t1, t2, dd, mv))                    # push-off: too short even counting rest
        elif mv < plaus:
            swim = min(t2 - t1, med)                          # Watch rest overlapped swimming (e.g. kickboard)
            badpause.append((t1, t2, mv, swim))
    drop = not a.keep_short
    if drop and short:
        ends = {t2: dd for t1, t2, dd, _ in short}; cum = 0; adj = []
        for t, d in dpts:
            cum += ends.get(t, 0); adj.append((t, d - cum))
        dpts = adj
    dropped_in = lambda x, y: sum(dd for t1, t2, dd, _ in short if x < t2 <= y) if drop else 0

    # --- per-second distance
    dist = {}
    for (t1, d1), (t2, d2) in zip(dpts, dpts[1:]):
        mov = [t for t in range(t1, t2) if not ispaused(t)] or list(range(t1, t2))
        bp = [b for b in badpause if b[0] == t1]
        if bp: mov = list(range(t2 - bp[0][3], t2))        # rest at the wall first, then the length
        movset = set(mov); k = 0
        for t in range(t1, t2):
            dist[t] = d1 + (d2 - d1) * k / len(mov)
            if t in movset: k += 1
    dist[dpts[-1][0]] = dpts[-1][1]
    for t in range(wstart, wend + 1):
        if t not in dist: dist[t] = dpts[-1][1] if t > dpts[-1][0] else dpts[0][1]

    def hrstats(x, y):
        v = [h for t, h in polar if x <= t <= y]
        return (round(sum(v) / len(v)), max(v)) if v else (255, 255)

    # --- output
    out = []
    first_rec = next(i for i, m in enumerate(wm) if m['gnum'] == REC)
    for m in wm[:first_rec]:
        if m['kind'] == 'def' and m['gnum'] in (LAP, SES):
            out.append(encode_def_from(m, [(15, 1, 2), (16, 1, 2)] if m['gnum'] == LAP else [(16, 1, 2), (17, 1, 2)]))
        elif m['kind'] == 'data' and m['gnum'] in (LAP, SES):
            x, y = (m['vals'][2], m['vals'][253]) if m['gnum'] == LAP else (wstart, wend)
            raw = bytearray(m['raw'])
            dd = dropped_in(x, y) if m['gnum'] == LAP else (sum(s[2] for s in short) if drop else 0)
            if dd:
                off = field_off(m['defn'], 9)
                raw[off:off + 4] = struct.pack('<I', struct.unpack('<I', raw[off:off + 4])[0] - dd)
            nf = sum(f[1] for f in m['defn']['fields'])
            out.append(bytes(raw[:1 + nf]) + bytes(hrstats(x, y)) + bytes(raw[1 + nf:]))
        else:
            out.append(m['raw'])
    out.append(encode_def(0, REC, [(253, 4, 134), (3, 1, 2), (5, 4, 134)]))
    missing = 0
    for t in range(wstart, wend + 1):
        h = hrmap.get(t) or nearest(t)
        missing += h is None
        out.append(bytes([0]) + struct.pack('<IBI', t, h or 255, round(dist[t])))

    body = b''.join(out)
    hdr = bytearray(wh); hdr[4:8] = struct.pack('<I', len(body))
    if len(hdr) == 14: hdr[12:14] = struct.pack('<H', crc16(bytes(hdr[:12])))
    f = bytes(hdr) + body; f += struct.pack('<H', crc16(f))
    open(a.out, 'wb').write(f)

    avg, mx = hrstats(wstart, wend)
    print(json.dumps(dict(
        records=wend - wstart + 1, hr_missing=missing, polar_samples=len(polar),
        hr_avg_window=avg, hr_max_window=mx,
        pauses=len(paused), pause_seconds=sum(y - x for x, y in paused),
        short_lengths=[dict(start_s=t1 - wstart, end_s=t2 - wstart, swim_s=mv, m=dd / 100) for t1, t2, dd, mv in short],
        median_length_s=med, pause_overrides=[dict(length_end_s=t2 - wstart, total_s=t2 - t1, swim_s_by_watch=mv, swim_s_used=sw) for t1, t2, mv, sw in badpause],
        removed_m=(sum(s[2] for s in short) / 100 if drop else 0),
        watch_distance_m=ses['vals'][9] / 100, out_distance_m=dpts[-1][1] / 100, bytes=len(f)), indent=1))


if __name__ == '__main__':
    main()
