/**
 * Brute-force solutions (obviously correct, slow) used by verify.ts to cross-check the TS references
 * on small random inputs. Each takes the full stdin and returns stdout without a trailing newline.
 * They deliberately use different algorithms from the references.
 */
import { Tokens } from "@/server/bank/coding/_kit";

type Brute = (input: string) => string;

/** Exponential brutes: only cross-checked on the tiny generated inputs, never on the problem's own tests. */
export const tinyOnly = new Set<string>(["code-edit-distance", "code-credit-bundles"]);

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const brutes: Record<string, Brute> = {
  "code-majority-label": (input) => {
    const t = Tokens.of(input);
    const labels = t.strs(t.int());
    const cands = [...new Set(labels)].map((l) => ({ l, c: labels.filter((x) => x === l).length }));
    cands.sort((a, b) => b.c - a.c || cmp(a.l, b.l));
    return cands[0].l;
  },

  "code-best-single-trade": (input) => {
    const t = Tokens.of(input);
    const p = t.ints(t.int());
    let best = 0;
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) best = Math.max(best, p[j] - p[i]);
    return String(best);
  },

  "code-balanced-brackets": (input) => {
    const t = Tokens.of(input);
    const k = t.int();
    const out: string[] = [];
    for (let i = 0; i < k; i++) {
      let s = t.str();
      for (;;) {
        const r = s.replace("()", "").replace("[]", "").replace("{}", "");
        if (r === s) break;
        s = r;
      }
      out.push(s === "" ? "YES" : "NO");
    }
    return out.join(" ");
  },

  "code-run-length-compression": (input) => {
    const s = Tokens.of(input).str();
    const runs = s.match(/(.)\1*/g) ?? [];
    const c = runs.map((r) => r[0] + r.length).join("");
    return c.length < s.length ? c : s;
  },

  "code-sensor-window-alerts": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const k = t.int();
    const thr = t.int();
    const a = t.ints(n);
    let count = 0;
    for (let i = 0; i + k <= n; i++) {
      let s = 0;
      for (let j = i; j < i + k; j++) s += a[j];
      if (s / k >= thr - 1e-9 && s >= thr * k) count++;
    }
    return String(count);
  },

  "code-merge-user-sessions": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    let iv: [number, number][] = [];
    for (let i = 0; i < n; i++) iv.push([t.int(), t.int()]);
    // repeatedly merge any overlapping/touching pair until stable
    let changed = true;
    while (changed) {
      changed = false;
      outer: for (let i = 0; i < iv.length; i++) {
        for (let j = i + 1; j < iv.length; j++) {
          const [a, b] = [iv[i], iv[j]];
          if (a[0] <= b[1] && b[0] <= a[1]) {
            const merged: [number, number] = [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
            iv = iv.filter((_, x) => x !== i && x !== j);
            iv.push(merged);
            changed = true;
            break outer;
          }
        }
      }
    }
    return `${iv.length} ${iv.reduce((s, [a, b]) => s + b - a, 0)}`;
  },

  "code-feature-flag-rollout": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const q = t.int();
    const salt = t.str();
    const ids = t.strs(n);
    const buckets = ids.map((id) => {
      let h = BigInt(0);
      for (const ch of `${salt}:${id}`) h = (h * BigInt(31) + BigInt(ch.charCodeAt(0))) % BigInt(1_000_000_007);
      return Number(h % BigInt(100));
    });
    const out: number[] = [];
    for (let i = 0; i < q; i++) {
      const p = t.int();
      out.push(buckets.filter((b) => b < p).length);
    }
    return out.join(" ");
  },

  "code-sql-group-by": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const h = t.int();
    const rows: { d: string; a: number }[] = [];
    for (let i = 0; i < n; i++) rows.push({ d: t.str(), a: t.int() });
    const depts = [...new Set(rows.map((r) => r.d))];
    const res = depts
      .map((d) => {
        const rs = rows.filter((r) => r.d === d);
        return { d, c: rs.length, s: rs.reduce((x, r) => x + r.a, 0), m: Math.max(...rs.map((r) => r.a)) };
      })
      .filter((g) => g.c >= h)
      .sort((x, y) => y.s - x.s || cmp(x.d, y.d));
    return res.length ? res.map((g) => `${g.d} ${g.c} ${g.s} ${g.m}`).join("\n") : "EMPTY";
  },

  "code-server-clusters": (input) => {
    const t = Tokens.of(input);
    const r = t.int();
    const c = t.int();
    const g = t.strs(r);
    // label propagation: every rack starts with its own label, repeatedly take the min neighbour label
    const label: number[][] = g.map((row, i) => [...row].map((ch, j) => (ch === "#" ? i * c + j : -1)));
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < r; i++)
        for (let j = 0; j < c; j++) {
          if (label[i][j] < 0) continue;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const [x, y] = [i + di, j + dj];
            if (x >= 0 && x < r && y >= 0 && y < c && label[x][y] >= 0 && label[x][y] < label[i][j]) {
              label[i][j] = label[x][y];
              changed = true;
            }
          }
        }
    }
    const sizes = new Map<number, number>();
    for (const row of label) for (const l of row) if (l >= 0) sizes.set(l, (sizes.get(l) ?? 0) + 1);
    return `${sizes.size} ${sizes.size ? Math.max(...sizes.values()) : 0}`;
  },

  "code-api-rate-limiter": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const limit = t.int();
    const w = t.int();
    const accepted: { ts: number; c: string }[] = [];
    let rejected = 0;
    for (let i = 0; i < n; i++) {
      const ts = t.int();
      const c = t.str();
      const inWindow = accepted.filter((a) => a.c === c && a.ts > ts - w && a.ts <= ts).length;
      if (inWindow < limit) accepted.push({ ts, c });
      else rejected++;
    }
    return String(rejected);
  },

  "code-lru-cache": (input) => {
    const t = Tokens.of(input);
    const cap = t.int();
    const q = t.int();
    let list: { k: number; v: number; used: number }[] = [];
    const out: number[] = [];
    for (let i = 0; i < q; i++) {
      const op = t.str();
      const k = t.int();
      const e = list.find((x) => x.k === k);
      if (op === "GET") {
        if (e) {
          e.used = i;
          out.push(e.v);
        } else out.push(-1);
      } else {
        const v = t.int();
        if (e) {
          e.v = v;
          e.used = i;
        } else {
          list.push({ k, v, used: i });
          if (list.length > cap) {
            const lru = list.reduce((a, b) => (b.used < a.used ? b : a));
            list = list.filter((x) => x !== lru);
          }
        }
      }
    }
    return out.join(" ");
  },

  "code-top-k-endpoints": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const k = t.int();
    const m = t.int();
    const entries: { p: string; l: number }[] = [];
    for (let i = 0; i < n; i++) entries.push({ p: t.str(), l: t.int() });
    const paths = [...new Set(entries.map((e) => e.p))];
    const stats = paths
      .map((p) => {
        const ls = entries.filter((e) => e.p === p).map((e) => e.l);
        return { p, cnt: ls.length, sum: ls.reduce((a, b) => a + b, 0) };
      })
      .filter((s) => s.cnt >= m);
    // selection by repeated extraction of the maximum (BigInt cross-multiplication)
    const out: string[] = [];
    while (out.length < k && stats.length) {
      let bi = 0;
      for (let i = 1; i < stats.length; i++) {
        const a = BigInt(stats[i].sum) * BigInt(stats[bi].cnt);
        const b = BigInt(stats[bi].sum) * BigInt(stats[i].cnt);
        if (a > b || (a === b && stats[i].p < stats[bi].p)) bi = i;
      }
      out.push(stats[bi].p);
      stats.splice(bi, 1);
    }
    return out.length ? out.join(" ") : "NONE";
  },

  "code-build-order": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const m = t.int();
    const deps: number[][] = Array.from({ length: n + 1 }, () => []);
    for (let i = 0; i < m; i++) {
      const a = t.int();
      const b = t.int();
      deps[b].push(a);
    }
    const built = new Array<boolean>(n + 1).fill(false);
    const order: number[] = [];
    for (let step = 0; step < n; step++) {
      let pickV = -1;
      for (let v = 1; v <= n && pickV < 0; v++) if (!built[v] && deps[v].every((d) => built[d])) pickV = v;
      if (pickV < 0) return "-1";
      built[pickV] = true;
      order.push(pickV);
    }
    return order.join(" ");
  },

  "code-org-chart-diameter": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const adj: number[][] = Array.from({ length: n + 1 }, () => []);
    for (let v = 2; v <= n; v++) {
      const p = t.int();
      adj[v].push(p);
      adj[p].push(v);
    }
    let best = 0;
    for (let s = 1; s <= n; s++) {
      const dist = new Array<number>(n + 1).fill(-1);
      dist[s] = 0;
      const q = [s];
      for (let h = 0; h < q.length; h++)
        for (const w of adj[q[h]])
          if (dist[w] < 0) {
            dist[w] = dist[q[h]] + 1;
            q.push(w);
          }
      best = Math.max(best, ...dist);
    }
    return String(best);
  },

  "code-next-higher-load": (input) => {
    const t = Tokens.of(input);
    const a = t.ints(t.int());
    return a
      .map((x, i) => {
        for (let j = i + 1; j < a.length; j++) if (a[j] > x) return j - i;
        return 0;
      })
      .join(" ");
  },

  "code-net-flow-periods": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const k = t.int();
    const a = t.ints(n);
    let count = 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = i; j < n; j++) {
        s += a[j];
        if (s === k) count++;
      }
    }
    return String(count);
  },

  "code-delivery-route": (input) => {
    const t = Tokens.of(input);
    const r = t.int();
    const c = t.int();
    const g = t.strs(r);
    // Bellman–Ford style relaxation until stable
    const dist = Array.from({ length: r }, () => new Array<number>(c).fill(Infinity));
    dist[0][0] = 0;
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < r; i++)
        for (let j = 0; j < c; j++) {
          if (g[i][j] === "#" || dist[i][j] === Infinity) continue;
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const [x, y] = [i + di, j + dj];
            if (x < 0 || y < 0 || x >= r || y >= c || g[x][y] === "#") continue;
            const nd = dist[i][j] + Number(g[x][y]);
            if (nd < dist[x][y]) {
              dist[x][y] = nd;
              changed = true;
            }
          }
        }
    }
    const d = dist[r - 1][c - 1];
    return d === Infinity ? "-1" : String(d);
  },

  "code-streaming-median": (input) => {
    const t = Tokens.of(input);
    const a = t.ints(t.int());
    const out: number[] = [];
    for (let i = 1; i <= a.length; i++) {
      const s = a.slice(0, i).sort((x, y) => x - y);
      out.push(s[Math.ceil(i / 2) - 1]);
    }
    return out.join(" ");
  },

  "code-edit-distance": (input) => {
    const t = Tokens.of(input);
    const a = t.str();
    const b = t.str();
    const lev = (i: number, j: number): number => {
      if (i === 0) return j;
      if (j === 0) return i;
      return Math.min(lev(i - 1, j) + 1, lev(i, j - 1) + 1, lev(i - 1, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1));
    };
    return String(lev(a.length, b.length));
  },

  "code-shortest-incident-window": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const k = t.int();
    const e = t.ints(n);
    const req = t.ints(k);
    let best = -1;
    for (let i = 0; i < n; i++)
      for (let j = i; j < n; j++) {
        const s = new Set(e.slice(i, j + 1));
        if (req.every((x) => s.has(x))) {
          if (best < 0 || j - i + 1 < best) best = j - i + 1;
          break;
        }
      }
    return String(best);
  },

  "code-batch-capacity": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const d = t.int();
    const s = t.ints(n);
    // exact DP over partitions: best[i][j] = min max-batch for first i jobs in j batches
    const best = Array.from({ length: n + 1 }, () => new Array<number>(d + 1).fill(Infinity));
    best[0][0] = 0;
    for (let i = 1; i <= n; i++)
      for (let j = 1; j <= d; j++)
        for (let p = 0; p < i; p++) {
          let sum = 0;
          for (let x = p; x < i; x++) sum += s[x];
          best[i][j] = Math.min(best[i][j], Math.max(best[p][j - 1], sum));
        }
    return String(Math.min(...best[n]));
  },

  "code-credit-bundles": (input) => {
    const t = Tokens.of(input);
    const m = t.int();
    const n = t.int();
    const b: [number, number][] = [];
    for (let i = 0; i < m; i++) b.push([t.int(), t.int()]);
    const go = (need: number): number => (need <= 0 ? 0 : Math.min(...b.map(([s, p]) => p + go(need - s))));
    return String(go(n));
  },

  "code-ranking-disagreement": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const a = t.ints(n);
    const b = t.ints(n);
    let count = 0;
    for (let x = 1; x <= n; x++)
      for (let y = x + 1; y <= n; y++) {
        const ordA = a.indexOf(x) < a.indexOf(y);
        const ordB = b.indexOf(x) < b.indexOf(y);
        if (ordA !== ordB) count++;
      }
    return String(count);
  },

  "code-classifier-metrics": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const k = t.int();
    const y = t.ints(n);
    const p = t.ints(n);
    // rational helpers with a naive common-divisor search (independent of the reference's gcd + F1 identity)
    const reduce = (num: number, den: number): string => {
      if (num === 0 || den === 0) return "0/1";
      for (let g = Math.min(num, den); g > 1; g--) if (num % g === 0 && den % g === 0) return `${num / g}/${den / g}`;
      return `${num}/${den}`;
    };
    const lines = [reduce(y.filter((v, i) => v === p[i]).length, n)];
    for (let c = 0; c < k; c++) {
      let tp = 0;
      let fp = 0;
      let fn = 0;
      for (let i = 0; i < n; i++) {
        if (y[i] === c && p[i] === c) tp++;
        else if (p[i] === c) fp++;
        else if (y[i] === c) fn++;
      }
      // precision a/b, recall c/d; F1 = 2·(a/b)(c/d) / (a/b + c/d) = 2ac / (ad + cb)
      const [a, b] = [tp, tp + fp];
      const [cc, d] = [tp, tp + fn];
      const f1 = b === 0 || d === 0 ? "0/1" : reduce(2 * a * cc, a * d + cc * b);
      lines.push(`${c} ${reduce(a, b)} ${reduce(cc, d)} ${f1}`);
    }
    return lines.join("\n");
  },

  "code-grid-kmeans": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const k = t.int();
    const rounds = t.int();
    const pts = Array.from({ length: n }, () => ({ x: t.int(), y: t.int() }));
    let centres = pts.slice(0, k).map((q) => ({ ...q }));
    let prev: number[] | null = null;
    for (let r = 0; r < rounds; r++) {
      const labels = pts.map((q) => {
        const ranked = centres
          .map((c, j) => ({ j, d: (q.x - c.x) * (q.x - c.x) + (q.y - c.y) * (q.y - c.y) }))
          .sort((u, v) => u.d - v.d || u.j - v.j);
        return ranked[0].j;
      });
      if (prev !== null && labels.join(",") === prev.join(",")) break;
      prev = labels;
      centres = centres.map((c, j) => {
        const mine = pts.filter((_, i) => labels[i] === j);
        if (mine.length === 0) return c;
        const sx = mine.reduce((s, q) => s + q.x, 0);
        const sy = mine.reduce((s, q) => s + q.y, 0);
        return { x: (sx - (sx % mine.length)) / mine.length, y: (sy - (sy % mine.length)) / mine.length };
      });
    }
    return (prev ?? []).join(" ");
  },

  "code-permission-masks": (input) => {
    const t = Tokens.of(input);
    const n = t.int();
    const q = t.int();
    t.int();
    const users = t.ints(n);
    const out: number[] = [];
    for (let i = 0; i < q; i++) {
      const r = t.int();
      out.push(users.filter((u) => (u & r) === r).length);
    }
    return out.join(" ");
  },
};
