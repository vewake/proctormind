import sys

PAIR = {")": "(", "]": "[", "}": "{"}


def ok(s):
    st = []
    for ch in s:
        if ch in "([{":
            st.append(ch)
        elif not st or st.pop() != PAIR[ch]:
            return False
    return not st


def main():
    data = sys.stdin.read().split()
    k = int(data[0])
    print(" ".join("YES" if ok(s) else "NO" for s in data[1:1 + k]))


main()
