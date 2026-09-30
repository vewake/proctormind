import sys
from collections import deque


def main():
    data = sys.stdin.read().split()
    n, limit, w = int(data[0]), int(data[1]), int(data[2])
    win = {}
    rejected = 0
    for i in range(n):
        t, c = int(data[3 + 2 * i]), data[4 + 2 * i]
        q = win.get(c)
        if q is None:
            q = win[c] = deque()
        while q and q[0] <= t - w:
            q.popleft()
        if len(q) < limit:
            q.append(t)
        else:
            rejected += 1
    print(rejected)


main()
