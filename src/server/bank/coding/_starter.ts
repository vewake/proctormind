/**
 * Shared snippets for starter code. Starter templates are written with String.raw so that
 * escape sequences such as "\n" or /\s+/ reach the candidate's editor verbatim.
 */

/** Fast whitespace tokenizer for Java starters (nested inside `public class Main`). */
export const JAVA_READER = String.raw`    // Fast whitespace-separated token reader (System.in).
    static final class FastReader {
        private final InputStream in;
        private final byte[] buf = new byte[1 << 16];
        private int len = 0, ptr = 0;

        FastReader(InputStream in) { this.in = in; }

        private int read() throws IOException {
            if (ptr == len) {
                len = in.read(buf, 0, buf.length);
                ptr = 0;
                if (len <= 0) { len = 0; return -1; }
            }
            return buf[ptr++];
        }

        String next() throws IOException {
            int c = read();
            while (c != -1 && c <= ' ') c = read();
            if (c == -1) return null;
            StringBuilder sb = new StringBuilder();
            while (c != -1 && c > ' ') { sb.append((char) c); c = read(); }
            return sb.toString();
        }

        int nextInt() throws IOException { return Integer.parseInt(next()); }

        long nextLong() throws IOException { return Long.parseLong(next()); }
    }`;

/** Reads all of stdin into whitespace-separated tokens (Node). */
export const JS_READ_TOKENS = String.raw`const data = require("fs").readFileSync(0, "utf8").split(/\s+/).filter(Boolean);
  let pos = 0;
  const next = () => data[pos++];
  const nextInt = () => Number(data[pos++]);`;
