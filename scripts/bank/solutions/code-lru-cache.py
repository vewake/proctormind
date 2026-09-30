import sys
from collections import OrderedDict


def main():
    data = sys.stdin.read().split()
    cap, q = int(data[0]), int(data[1])
    cache = OrderedDict()
    out = []
    p = 2
    for _ in range(q):
        if data[p] == "GET":
            k = int(data[p + 1])
            p += 2
            if k in cache:
                cache.move_to_end(k)
                out.append(cache[k])
            else:
                out.append(-1)
        else:
            k, v = int(data[p + 1]), int(data[p + 2])
            p += 3
            cache[k] = v
            cache.move_to_end(k)
            if len(cache) > cap:
                cache.popitem(last=False)
    print(" ".join(map(str, out)))


main()
