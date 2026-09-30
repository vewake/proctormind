import sys


def main():
    data = sys.stdin.buffer.read().split()
    n, k = int(data[0]), int(data[1])
    ev = data[2:2 + n]
    need = {x: 0 for x in data[2 + n:2 + n + k]}
    missing = k
    best = n + 1
    left = 0
    for right, x in enumerate(ev):
        if x in need:
            if need[x] == 0:
                missing -= 1
            need[x] += 1
        while missing == 0:
            if right - left + 1 < best:
                best = right - left + 1
            y = ev[left]
            if y in need:
                need[y] -= 1
                if need[y] == 0:
                    missing += 1
            left += 1
    print(best if best <= n else -1)


main()
