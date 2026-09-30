import sys
from operator import add


def main():
    data = sys.stdin.buffer.read().split()
    n, q, b = int(data[0]), int(data[1]), int(data[2])
    size = 1 << b
    f = [0] * size
    for tok in data[3:3 + n]:
        f[int(tok)] += 1
    bit = 1
    while bit < size:
        for base in range(0, size, 2 * bit):
            f[base:base + bit] = map(add, f[base:base + bit], f[base + bit:base + 2 * bit])
        bit <<= 1
    print(" ".join(str(f[int(tok)]) for tok in data[3 + n:3 + n + q]))


main()
