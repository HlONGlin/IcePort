FROM rust:bookworm AS core
WORKDIR /build
COPY core/ ./
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    CARGO_PROFILE_DEV_DEBUG=0 cargo build --locked && cp target/debug/iceport-egress /iceport-egress

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    firefox-esr tigervnc-standalone-server fonts-noto-cjk fonts-liberation \
    ca-certificates dbus-x11 openbox x11-utils xauth xdotool \
    && rm -rf /var/lib/apt/lists/*
RUN apt-get -o Acquire::Retries=3 update && apt-get -o Acquire::Retries=3 install -y --no-install-recommends firefox-esr-l10n-zh-cn \
    && rm -rf /var/lib/apt/lists/*
RUN apt-get -o Acquire::Retries=3 update && apt-get -o Acquire::Retries=3 install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*
COPY --from=core /iceport-egress /usr/local/bin/iceport-egress
RUN mkdir /ipc && chmod 1777 /ipc && mkdir -p /etc/firefox/policies
# D-Bus requires a passwd entry for the NAS owner's numeric UID.
ARG ICEPORT_UID=1000
ARG ICEPORT_GID=1000
RUN test "$ICEPORT_UID" -gt 0 && test "$ICEPORT_GID" -gt 0 && \
    (getent passwd "$ICEPORT_UID" >/dev/null || \
    printf 'iceport:x:%s:%s:IcePort:/tmp:/usr/sbin/nologin\n' "$ICEPORT_UID" "$ICEPORT_GID" >> /etc/passwd)
WORKDIR /opt/iceport
COPY worker.mjs nodes.mjs files.mjs openbox.xml ./
COPY autoconfig.js /usr/lib/firefox-esr/defaults/pref/iceport.js
COPY iceport.cfg /usr/lib/firefox-esr/iceport.cfg
COPY policies.json /etc/firefox/policies/policies.json
USER node
CMD ["node","worker.mjs"]
