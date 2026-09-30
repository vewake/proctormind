import sys

MOD = 1_000_000_007


def main():
    data = sys.stdin.read().split()
    n, q, salt = int(data[0]), int(data[1]), data[2]
    cnt = [0] * 101
    for uid in data[3:3 + n]:
        h = 0
        for ch in salt + ":" + uid:
            h = (h * 31 + ord(ch)) % MOD
        cnt[h % 100 + 1] += 1
    for b in range(1, 101):
        cnt[b] += cnt[b - 1]
    print(" ".join(str(cnt[int(p)]) for p in data[3 + n:3 + n + q]))


main()
