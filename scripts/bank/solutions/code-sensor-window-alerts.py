import sys
from itertools import accumulate


def main():
    data = sys.stdin.buffer.read().split()
    n, k, t = int(data[0]), int(data[1]), int(data[2])
    pre = [0] + list(accumulate(map(int, data[3:3 + n])))
    target = t * k
    print(sum(1 for i in range(k, n + 1) if pre[i] - pre[i - k] >= target))


main()
