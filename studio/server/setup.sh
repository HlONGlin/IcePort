#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
uid="$(id -u)"
gid="$(id -g)"
if [ "$uid" = 0 ]; then
  uid=1000
  gid=1000
fi
if [ ! -f .env ]; then
  random_token() {
    value=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
    [ "${#value}" = 64 ] || exit 1
    printf '%s' "$value"
  }
  user_token="$(random_token)"
  admin_token="$(random_token)"
  set -C
  cat > .env <<EOF
ICEPORT_TOKEN=$user_token
ICEPORT_ADMIN_TOKEN=$admin_token
ICEPORT_UID=$uid
ICEPORT_GID=$gid
ICEPORT_BIND=127.0.0.1
ICEPORT_PORT=47652
EOF
  set +C
  echo "已生成 .env，普通与管理员令牌请在 NAS 本机查看。"
fi
if [ ! -d data ]; then
  mkdir data
  if [ "$(id -u)" = 0 ]; then
    chown "$uid:$gid" data
  fi
fi
if [ "${1:-}" = "--cloud" ] || [ "${1:-}" = "--init-cloud" ]; then
  if [ ! -d browsers ]; then
    mkdir browsers
    if [ "$(id -u)" = 0 ]; then
      chown "$uid:$gid" browsers
    fi
  fi
  if [ "${1:-}" = "--init-cloud" ]; then exit 0; fi
  docker compose -f compose.yaml -f compose.cloud.yaml up -d --build
elif [ "${1:-}" = "--init-only" ]; then
  exit 0
else
  docker compose up -d
fi
echo "请把 NAS 的 HTTPS 反向代理指向 http://127.0.0.1:47652，访问根路径即可。"
echo "如修改了 .env 中的绑定或端口，请按实际值配置。"
