import sys
import heapq


def main():
    data = sys.stdin.read().split()
    r, c = int(data[0]), int(data[1])
    grid = "".join(data[2:2 + r])
    cost = [0 if ch == "#" else ord(ch) - 48 for ch in grid]
    INF = float("inf")
    dist = [INF] * (r * c)
    dist[0] = 0
    pq = [(0, 0)]
    target = r * c - 1
    while pq:
        d, v = heapq.heappop(pq)
        if d > dist[v]:
            continue
        if v == target:
            print(d)
            return
        i, j = divmod(v, c)
        for w, okm in ((v - c, i > 0), (v + c, i < r - 1), (v - 1, j > 0), (v + 1, j < c - 1)):
            if okm and cost[w]:
                nd = d + cost[w]
                if nd < dist[w]:
                    dist[w] = nd
                    heapq.heappush(pq, (nd, w))
    print(-1)


main()
