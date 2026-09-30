import sys


def days_needed(sizes, cap):
    days, cur = 1, 0
    for x in sizes:
        if cur + x > cap:
            days += 1
            cur = x
        else:
            cur += x
    return days


def main():
    data = sys.stdin.buffer.read().split()
    n, d = int(data[0]), int(data[1])
    sizes = list(map(int, data[2:2 + n]))
    lo, hi = max(sizes), sum(sizes)
    while lo < hi:
        mid = (lo + hi) // 2
        if days_needed(sizes, mid) <= d:
            hi = mid
        else:
            lo = mid + 1
    print(lo)


main()
