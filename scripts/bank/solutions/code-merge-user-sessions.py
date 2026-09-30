import sys


def main():
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    vals = list(map(int, data[1:1 + 2 * n]))
    iv = sorted(zip(vals[0::2], vals[1::2]))
    visits, total = 0, 0
    cs, ce = iv[0]
    for s, e in iv[1:]:
        if s <= ce:
            if e > ce:
                ce = e
        else:
            visits += 1
            total += ce - cs
            cs, ce = s, e
    visits += 1
    total += ce - cs
    print(visits, total)


main()
