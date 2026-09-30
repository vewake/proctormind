import sys
from itertools import groupby


def main():
    s = sys.stdin.read().split()[0]
    c = "".join(ch + str(len(list(g))) for ch, g in groupby(s))
    print(c if len(c) < len(s) else s)


main()
