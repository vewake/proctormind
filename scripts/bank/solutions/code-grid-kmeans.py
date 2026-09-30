import sys


def main():
    data = sys.stdin.buffer.read().split()
    n, k, rounds = int(data[0]), int(data[1]), int(data[2])
    xs = [int(v) for v in data[3:3 + 2 * n:2]]
    ys = [int(v) for v in data[4:4 + 2 * n:2]]
    cx = xs[:k]
    cy = ys[:k]
    labels = None
    ks = range(k)
    for _ in range(rounds):
        new = []
        append = new.append
        cs = list(zip(cx, cy))
        for x, y in zip(xs, ys):
            best = 0
            bd = -1
            j = 0
            for a, b in cs:
                d = (x - a) * (x - a) + (y - b) * (y - b)
                if bd < 0 or d < bd:
                    bd = d
                    best = j
                j += 1
            append(best)
        if labels is not None and new == labels:
            break
        labels = new
        sx = [0] * k
        sy = [0] * k
        cnt = [0] * k
        for i, l in enumerate(labels):
            sx[l] += xs[i]
            sy[l] += ys[i]
            cnt[l] += 1
        for j in ks:
            if cnt[j]:
                cx[j] = sx[j] // cnt[j]
                cy[j] = sy[j] // cnt[j]
    print(" ".join(map(str, labels)))


main()
