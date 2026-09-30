import sys
from functools import cmp_to_key


def main():
    data = sys.stdin.read().split()
    n, k, m = int(data[0]), int(data[1]), int(data[2])
    cnt, tot = {}, {}
    for i in range(n):
        p, lat = data[3 + 2 * i], int(data[4 + 2 * i])
        cnt[p] = cnt.get(p, 0) + 1
        tot[p] = tot.get(p, 0) + lat
    elig = [p for p in cnt if cnt[p] >= m]

    def order(a, b):
        x, y = tot[a] * cnt[b], tot[b] * cnt[a]
        if x != y:
            return -1 if x > y else 1
        return -1 if a < b else (1 if a > b else 0)

    elig.sort(key=cmp_to_key(order))
    print(" ".join(elig[:k]) if elig else "NONE")


main()
