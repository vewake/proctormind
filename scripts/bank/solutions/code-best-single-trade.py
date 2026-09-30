import sys


def main():
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    best, lo = 0, None
    for tok in data[1:1 + n]:
        p = int(tok)
        if lo is None or p < lo:
            lo = p
        elif p - lo > best:
            best = p - lo
    print(best)


main()
