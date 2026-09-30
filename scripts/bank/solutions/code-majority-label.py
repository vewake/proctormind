import sys
from collections import Counter


def main():
    data = sys.stdin.read().split()
    n = int(data[0])
    counts = Counter(data[1:1 + n])
    best = max(counts.values())
    print(min(label for label, c in counts.items() if c == best))


main()
