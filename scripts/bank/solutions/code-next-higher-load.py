import sys


def main():
    data = sys.stdin.buffer.read().split()
    n = int(data[0])
    a = list(map(int, data[1:1 + n]))
    ans = [0] * n
    # scan from the right keeping candidates for "next strictly higher"
    st = []
    for i in range(n - 1, -1, -1):
        x = a[i]
        while st and a[st[-1]] <= x:
            st.pop()
        if st:
            ans[i] = st[-1] - i
        st.append(i)
    print(" ".join(map(str, ans)))


main()
