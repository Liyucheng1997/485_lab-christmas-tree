#!/usr/bin/env bash
# 更新 gift.liyucheng.me 的存信服务和 nginx 配置。页面本身跟着 GitHub Pages 走，不用管。
set -euo pipefail
cd "$(dirname "$0")/.."
HOST=${1:-liyucheng-server}
TMP=$(ssh "$HOST" mktemp -d)
scp -q server/gift-server.mjs deploy/app-gift.service deploy/nginx-gift.conf "$HOST:$TMP/"
ssh "$HOST" "TMP=$TMP bash -s" <<'REMOTE'
set -euo pipefail
sudo install -d -o ubuntu -g ubuntu /opt/apps/gift
install -m 644 "$TMP/gift-server.mjs" /opt/apps/gift/
sudo install -m 644 "$TMP/app-gift.service" /etc/systemd/system/app-gift.service
sudo systemctl daemon-reload
sudo systemctl enable -q app-gift
sudo systemctl restart app-gift

SITE=/etc/nginx/sites-available/gift.liyucheng.me
sudo mkdir -p /var/cache/nginx
if ! sudo grep -q ssl_certificate "$SITE" 2>/dev/null; then # certbot 接管以后不再覆盖
  sudo install -m 644 "$TMP/nginx-gift.conf" "$SITE"
  sudo ln -sf "$SITE" /etc/nginx/sites-enabled/gift.liyucheng.me
  # 配置有问题就撤掉这个站点，绝不带着坏配置重载
  sudo nginx -t || { sudo rm -f /etc/nginx/sites-enabled/gift.liyucheng.me; exit 1; }
  sudo systemctl reload nginx
  # 可能撞上系统的自动续期，等它跑完
  for i in 1 2 3 4; do
    sudo certbot --nginx -d gift.liyucheng.me --non-interactive --redirect && break
    [ "$i" = 4 ] && exit 1
    sleep 20
  done
fi
rm -rf "$TMP"
sleep 1
systemctl is-active app-gift
curl -fsS http://127.0.0.1:4485/api/health; echo
REMOTE
