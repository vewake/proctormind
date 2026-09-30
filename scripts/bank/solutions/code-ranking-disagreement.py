import sys


def count_inversions(a):
    # bottom-up merge sort counting inversions
    n = len(a)
    inv = 0
    width = 1
    src = a[:]
    while width < n:
        dst = []
        for lo in range(0, n, 2 * width):
            left = src[lo:lo + width]
            right = src[lo + width:lo + 2 * width]
            i = j = 0
            nl, nr = len(left), len(right)
            while i < nl and j < nr:
                if left[i] <= right[j]:
                    dst.append(left[i])
                    i += 1
                else:
                    dst.append(right[j])
                    inv += nl - i
                    j += 1
            dst.extend(left[i:])
            dst.extend(right[j:])
        src = dst
        width *= 2
    return inv


def main():
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    a = data[1:1 + n]
    pos = {x: i for i, x in enumerate(data[1 + n:1 + 2 * n])}
    print(count_inversions([pos[x] for x in a]))


main()
