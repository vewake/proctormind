import sys


def main():
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    parent = [0, 0] + [int(x) for x in data[1:n]]
    children = [[] for _ in range(n + 1)]
    for v in range(2, n + 1):
        children[parent[v]].append(v)
    # iterative post-order from the root: height of each subtree, best path through each node
    order = [1]
    for v in order:
        order.extend(children[v])
    height = [0] * (n + 1)
    best = 0
    for v in reversed(order):
        top1 = top2 = 0
        for w in children[v]:
            h = height[w] + 1
            if h > top1:
                top1, top2 = h, top1
            elif h > top2:
                top2 = h
        height[v] = top1
        if top1 + top2 > best:
            best = top1 + top2
    print(best)


main()
