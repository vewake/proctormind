import sys
from math import gcd


def frac(num, den):
    if num == 0 or den == 0:
        return "0/1"
    g = gcd(num, den)
    return "%d/%d" % (num // g, den // g)


def main():
    data = sys.stdin.buffer.read().split()
    n, k = int(data[0]), int(data[1])
    truth = data[2:2 + n]
    pred = data[2 + n:2 + 2 * n]
    tp = [0] * k
    actual = [0] * k
    predicted = [0] * k
    correct = 0
    for a, b in zip(truth, pred):
        y = int(a)
        p = int(b)
        actual[y] += 1
        predicted[p] += 1
        if y == p:
            tp[y] += 1
            correct += 1
    out = [frac(correct, n)]
    for c in range(k):
        fp = predicted[c] - tp[c]
        fn = actual[c] - tp[c]
        out.append("%d %s %s %s" % (c, frac(tp[c], predicted[c]), frac(tp[c], actual[c]), frac(2 * tp[c], 2 * tp[c] + fp + fn)))
    sys.stdout.write("\n".join(out) + "\n")


main()
