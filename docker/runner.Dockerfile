# ProctorMind code-execution sandbox — one image for python / javascript / cpp / java.
# Built by `pnpm runner:setup` (scripts/runner-setup.ts) with build context `docker/`.
# Hardening (no network, memory/cpu/pid limits, read-only rootfs, dropped caps, non-root user)
# is applied at `docker run` time by src/server/runner/sandbox.ts.
FROM alpine:3.21

RUN apk add --no-cache python3 nodejs g++ musl-dev openjdk21-jdk

ENV JAVA_HOME=/usr/lib/jvm/default-jvm \
    PATH=/usr/lib/jvm/default-jvm/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=C.UTF-8

# Class-data-sharing archive: cuts JVM startup (javac + java) noticeably.
RUN java -Xshare:dump >/dev/null 2>&1 || true

# Precompiled <bits/stdc++.h> for the exact flags the harness compiles with (-O2 -std=c++17):
# turns a ~1.5 s parse into a ~0.2 s load for competitive-programming style C++.
RUN hdr="$(echo '#include <bits/stdc++.h>' | g++ -std=c++17 -x c++ -H -E - 2>&1 >/dev/null | grep -m1 'bits/stdc++.h' | sed 's/^\.* //')" \
 && g++ -O2 -std=c++17 -x c++-header "$hdr" -o "$hdr.gch"

RUN addgroup -S -g 10001 runner && adduser -S -D -H -u 10001 -G runner -h /tmp runner

COPY runner/harness.mjs /opt/runner/harness.mjs

USER 10001:10001
WORKDIR /tmp
ENTRYPOINT ["node", "/opt/runner/harness.mjs"]
