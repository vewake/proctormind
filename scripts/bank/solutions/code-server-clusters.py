import sys


def main():
    data = sys.stdin.read().split()
    r, c = int(data[0]), int(data[1])
    grid = "".join(data[2:2 + r])
    seen = bytearray(r * c)
    clusters, largest = 0, 0
    for s in range(r * c):
        if grid[s] != "#" or seen[s]:
            continue
        clusters += 1
        seen[s] = 1
        stack = [s]
        size = 0
        while stack:
            v = stack.pop()
            size += 1
            i, j = divmod(v, c)
            if i > 0 and grid[v - c] == "#" and not seen[v - c]:
                seen[v - c] = 1
                stack.append(v - c)
            if i < r - 1 and grid[v + c] == "#" and not seen[v + c]:
                seen[v + c] = 1
                stack.append(v + c)
            if j > 0 and grid[v - 1] == "#" and not seen[v - 1]:
                seen[v - 1] = 1
                stack.append(v - 1)
            if j < c - 1 and grid[v + 1] == "#" and not seen[v + 1]:
                seen[v + 1] = 1
                stack.append(v + 1)
        largest = max(largest, size)
    print(clusters, largest)


main()
