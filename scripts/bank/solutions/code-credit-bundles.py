import sys


def main():
    data = sys.stdin.buffer.read().split()
    m, n = int(data[0]), int(data[1])
    bundles = [(int(data[2 + 2 * i]), int(data[3 + 2 * i])) for i in range(m)]
    # keep only the cheapest price for each bundle size
    best = {}
    for s, p in bundles:
        if s not in best or p < best[s]:
            best[s] = p
    items = list(best.items())
    INF = float("inf")
    dp = [0] + [INF] * n
    for q in range(1, n + 1):
        b = INF
        for s, p in items:
            v = dp[q - s if q > s else 0] + p
            if v < b:
                b = v
        dp[q] = b
    print(dp[n])


main()
