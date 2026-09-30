import sys


def main():
    data = sys.stdin.buffer.read().split()
    n, k = int(data[0]), int(data[1])
    seen = {0: 1}
    pre = 0
    count = 0
    for tok in data[2:2 + n]:
        pre += int(tok)
        count += seen.get(pre - k, 0)
        seen[pre] = seen.get(pre, 0) + 1
    print(count)


main()
