import sys


def main():
    a, b = sys.stdin.read().split()[:2]
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i] + [0] * len(b)
        for j, cb in enumerate(b, 1):
            x = prev[j - 1] + (ca != cb)
            y = prev[j] + 1
            z = cur[j - 1] + 1
            cur[j] = x if x < y and x < z else (y if y < z else z)
        prev = cur
    print(prev[-1])


main()
