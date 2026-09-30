import sys
import heapq


def main():
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    low, high = [], []  # low: max-heap via negation, size ceil(m/2)
    out = []
    for tok in data[1:1 + n]:
        x = int(tok)
        if low and x > -low[0]:
            heapq.heappush(high, x)
        else:
            heapq.heappush(low, -x)
        if len(low) > len(high) + 1:
            heapq.heappush(high, -heapq.heappop(low))
        elif len(high) > len(low):
            heapq.heappush(low, -heapq.heappop(high))
        out.append(-low[0])
    print(" ".join(map(str, out)))


main()
