import sys


def main():
    data = sys.stdin.read().split()
    n, h = int(data[0]), int(data[1])
    agg = {}
    for i in range(n):
        d, a = data[2 + 2 * i], int(data[3 + 2 * i])
        g = agg.get(d)
        if g is None:
            agg[d] = [1, a, a]
        else:
            g[0] += 1
            g[1] += a
            if a > g[2]:
                g[2] = a
    rows = sorted(((d, g) for d, g in agg.items() if g[0] >= h), key=lambda x: (-x[1][1], x[0]))
    if not rows:
        print("EMPTY")
    else:
        sys.stdout.write("\n".join(f"{d} {g[0]} {g[1]} {g[2]}" for d, g in rows) + "\n")


main()
