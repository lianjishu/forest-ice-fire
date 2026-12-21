# Forest Ice Fire 服务器部署说明（Docker Compose）

面向 **4 vCPU / 4 GB 内存 / Ubuntu 22.04 或 24.04 LTS** 的单机部署。用 Docker Compose 启动两个容器：

| 服务     | 作用                                                        | 对外端口      |
| -------- | ----------------------------------------------------------- | ------------- |
| `nginx`  | 托管前端静态文件、终止 TLS、把 `/socket.io` 反代到 `server` | 80 / 443      |
| `server` | Node.js 进程，持有全部房间与权威模拟                        | 仅容器内 3000 |

> **重要：只能单实例运行。** 房间状态保存在 Node 进程内存里，没有 Redis 或数据库。开两个 `server` 副本会让玩家分到不同进程而互相看不到房间。本配置已固定为一个副本，请勿加 `deploy.replicas` 或在前面挂负载均衡。

**本说明已在真实环境验证过：**

| 验证项                                            | 结果                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `docker build --target server` / `--target nginx` | 两个目标均构建成功                                                                   |
| `server` 容器启动                                 | 非 root（`uid=1001(app)`），`/healthz`、`/readyz` 返回 200                           |
| 生产依赖安装（`--prod --filter`）                 | 只装 fastify / socket.io / zod，无 typescript / tsx / vite                           |
| `nginx -t`（http.conf / https.conf）              | 两份配置语法均通过                                                                   |
| compose 编排                                      | `depends_on: service_healthy` 生效，nginx 等 server 健康后才启动                     |
| WebSocket 端到端（TLS + 反代 + Origin 白名单）    | 允许的 Origin 成功握手并收到 `protocol:hello`；其他 Origin 被 `origin-rejected` 拒绝 |

未验证的部分：真实域名下的 Let's Encrypt 签发、证书自动续期、长期运行的资源占用。这些需在目标服务器上完成。

---

## 一、前置条件

服务器上需要：

```bash
# 确认系统版本
lsb_release -a

# 安装 Docker Engine 与 Compose 插件（官方脚本）
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"   # 重新登录后生效
```

验证：

```bash
docker --version          # 需要 24.x 及以上
docker compose version    # 需要 v2.20 及以上
```

放行防火墙端口（若启用了 ufw）：

```bash
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

> **80 端口必须空闲。** 若宿主机上已有 Nginx、Apache 或面板占用 80/443，`docker compose up` 会因端口冲突失败（或静默跳过该映射）。先确认：
>
> ```bash
> sudo ss -lntp | grep -E ':80|:443'
> ```
>
> 有占用就先停掉旧服务，或改 `compose.yaml` 里的 `ports` 映射（例如 `"8080:80"`）。

````

> **不要**把 3000 端口暴露到公网。`server` 只监听容器内网，外部一律经 Nginx。

---

## 二、获取代码

```bash
sudo mkdir -p /opt/forest-ice-fire
sudo chown "$USER":"$USER" /opt/forest-ice-fire

git clone https://gitee.com/yake2024/forest-ice-fire.git /opt/forest-ice-fire
# 或 GitHub：
# git clone git@github.com:lianjishu/forest-ice-fire.git /opt/forest-ice-fire

cd /opt/forest-ice-fire
git checkout dev
````

---

## 三、配置环境变量

```bash
cp deploy/.env.production.example .env
chmod 600 .env
nano .env
```

必须修改的值：

| 变量           | 说明                                                        | 示例                       |
| -------------- | ----------------------------------------------------------- | -------------------------- |
| `CORS_ORIGINS` | 允许连接 WebSocket 的**完整 Origin**，精确匹配，逗号分隔    | `https://game.example.com` |
| `TRUST_PROXY`  | 在自带 Nginx 后面**必须**为 `1`，否则所有玩家共用一个限流桶 | `1`                        |
| `LOG_LEVEL`    | 生产用 `info`                                               | `info`                     |

> `CORS_ORIGINS` 同时是 WebSocket 握手白名单。填错会让连接直接被拒（400 `origin not allowed`），控制台表现为连不上服务器。
>
> 首次在**没有域名/证书**时，先用 `http://<服务器IP>` 做冒烟测试，此时把 `CORS_ORIGINS` 设为 `http://<服务器IP>`。

`compose.yaml` 会覆盖容器内的 `HOST=0.0.0.0` 和 `PORT=3000`，无需在 `.env` 里设置。

---

## 四、首次启动（HTTP，无证书）

先用 HTTP 版本跑通，确认服务正常，再上 TLS。

```bash
cd /opt/forest-ice-fire

# 构建镜像（首次约 3-6 分钟，视网络而定）
docker compose build

# 启动
docker compose up -d

# 查看状态：两个服务都应是 healthy / running
docker compose ps

# 跟随日志
docker compose logs -f server
```

期望在日志里看到：

```json
{"level":30,...,"msg":"Server listening at http://0.0.0.0:3000"}
```

冒烟测试：

```bash
# 健康检查（容器内部）
docker compose exec server node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>r.text()).then(console.log)"

# 前端首页
curl -I http://127.0.0.1/

# 协议就绪检查
curl -s http://127.0.0.1/healthz
```

然后用浏览器打开 `http://<服务器IP>/`，用两个浏览器窗口（或一个普通窗口 + 一个无痕窗口）建房、加入、准备、开始，确认能移动。

---

## 五、启用 HTTPS

生产环境必须用 `wss://`。下面用 Let's Encrypt（certbot）签发证书。

### 5.1 准备域名

先把域名 `game.example.com` 的 A 记录指向服务器公网 IP，并确认 80 端口可从公网访问。

### 5.2 签发证书

Nginx 容器已把 `/usr/share/nginx/html` 作为 ACME webroot。用一次性 certbot 容器签发：

```bash
cd /opt/forest-ice-fire
mkdir -p deploy/certs

docker run --rm \
  -v "$PWD/deploy/certs:/etc/letsencrypt" \
  -v "$PWD/deploy/certs:/var/lib/letsencrypt" \
  -v "/var/www/certbot:/var/www/certbot" \
  certbot/certbot certonly --webroot -w /var/www/certbot \
  -d game.example.com --agree-tos -m you@example.com --no-eff-email
```

> 若 certbot 的 webroot 与 Nginx 容器内的目录不同，简单做法是改为 `--standalone` 模式：临时停掉 `nginx` 服务、映射 80 端口给 certbot、签发完成后再启动。或者直接用 DNS-01 插件（无需开放 80）。

把证书放到 Nginx 读取的位置：

```bash
sudo cp deploy/certs/live/game.example.com/fullchain.pem deploy/certs/fullchain.pem
sudo cp deploy/certs/live/game.example.com/privkey.pem   deploy/certs/privkey.pem
sudo chmod 644 deploy/certs/fullchain.pem
sudo chmod 600 deploy/certs/privkey.pem
```

### 5.3 切换到 HTTPS 配置

1. 编辑 `deploy/nginx/https.conf`，把 `example.com` 全部替换成你的域名。
2. 修改 `.env`：
   ```ini
   CORS_ORIGINS=https://game.example.com
   ```
3. 用环境变量指定使用 HTTPS 配置并重启：

   ```bash
   # 写进 .env 或启动时传入；写进 .env 更省事
   echo 'NGINX_CONF=./deploy/nginx/https.conf' >> .env
   docker compose up -d nginx
   ```

   > `compose.yaml` 里 `NGINX_CONF` 默认是 `./deploy/nginx/http.conf`。不设这一项就会继续用 HTTP 配置，即使证书已经就位。
   > 如果服务器上没有域名、只想用 IP 访问，则保持 `http.conf`，并把 `CORS_ORIGINS` 设为 `http://<服务器IP>`。

4. 验证：
   ```bash
   docker compose exec nginx nginx -t          # 配置语法检查，必须 successful
   docker compose exec nginx nginx -T | grep listen   # 确认在监听 443 ssl
   curl -I https://game.example.com/
   ```

浏览器打开 `https://game.example.com/`，完成一次双人建房→准备→开始→移动的冒烟。

### 5.4 证书自动续期

Let's Encrypt 证书 90 天过期。加一个宿主机 cron，每周尝试续期并重载 Nginx：

```bash
sudo crontab -e
```

加入：

```cron
0 3 * * 1 cd /opt/forest-ice-fire && docker run --rm -v "$PWD/deploy/certs:/etc/letsencrypt" -v "$PWD/deploy/certs:/var/lib/letsencrypt" -v "/var/www/certbot:/var/www/certbot" certbot/certbot renew --webroot -w /var/www/certbot --quiet && sudo cp deploy/certs/live/game.example.com/fullchain.pem deploy/certs/fullchain.pem && sudo cp deploy/certs/live/game.example.com/privkey.pem deploy/certs/privkey.pem && docker compose exec -T nginx nginx -s reload
```

---

## 六、日常运维

### 查看状态与日志

```bash
docker compose ps
docker compose logs -f --tail=100 server
docker compose logs -f --tail=100 nginx
```

日志按 `json-file` 驱动轮转（单文件 20 MB，保留 5 份），不会撑爆磁盘。

### 更新版本

```bash
cd /opt/forest-ice-fire
git pull
docker compose build
docker compose up -d          # 只重建变化的服务
docker compose ps             # 确认 healthy
```

更新会短暂中断现有对局（进程重启，内存中的房间丢失）。建议在低峰期发布，或先在页面提示维护。

### 重启 / 停止

```bash
docker compose restart server
docker compose down            # 停止并移除容器（保留镜像和证书）
```

### 资源占用（4 GB 主机的预算）

`compose.yaml` 已限制：

| 服务     | 内存上限 | CPU 上限 |
| -------- | -------- | -------- |
| `server` | 2 GB     | 3.0 核   |
| `nginx`  | 256 MB   | 0.5 核   |

给系统、Docker daemon 和页缓存留约 1.7 GB。监控命令：

```bash
docker stats --no-stream
free -h
```

---

## 七、回滚

镜像带 `:latest` 标签，旧镜像会被新构建覆盖。要保留可回滚的版本，发布前先给当前镜像打标签：

```bash
# 发布前
docker tag forest-ice-fire-server:latest forest-ice-fire-server:prev
docker tag forest-ice-fire-nginx:latest  forest-ice-fire-nginx:prev

# 出问题时
docker tag forest-ice-fire-server:prev forest-ice-fire-server:latest
docker tag forest-ice-fire-nginx:prev  forest-ice-fire-nginx:latest
docker compose up -d --no-build
```

更稳妥的做法是发布时用提交号打标签（`forest-ice-fire-server:$(git rev-parse --short HEAD)`），回滚时改 `compose.yaml` 里的 `image:` 指向。

---

## 八、故障排查

| 现象                                                | 原因                                            | 处理                                                                                                               |
| --------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 浏览器一直"连接中"                                  | `CORS_ORIGINS` 与实际访问的 Origin 不一致       | 打开浏览器控制台看 WebSocket 握手是否 400；把页面实际 Origin 精确写进 `CORS_ORIGINS` 后重启 `server`               |
| 握手 400 `origin not allowed`                       | 同上                                            | 同上                                                                                                               |
| `/socket.io` 502                                    | `server` 未启动或未 healthy                     | `docker compose ps`、`docker compose logs server`                                                                  |
| 所有玩家很快被限流                                  | 未设 `TRUST_PROXY=1`，全部落在 Nginx 的 IP 桶里 | `.env` 设 `TRUST_PROXY=1` 后重启 `server`                                                                          |
| `nginx` 启动即退出                                  | 证书路径错或 `https.conf` 里域名没替换          | `docker compose logs nginx`；`docker compose exec nginx nginx -t`                                                  |
| `nginx -t` 报 `host not found in upstream "server"` | 在 compose 之外单独跑 `nginx -t`                | 正常现象：`server` 是 compose 网络里的主机名，只在栈内可解析；在栈内执行 `docker compose exec nginx nginx -t` 即可 |
| 80/443 端口起不来或映射缺失                         | 宿主机已有服务占用该端口                        | `sudo ss -lntp \| grep -E ':80\|:443'`，停掉占用或改 `ports` 映射                                                  |
| 页面白屏                                            | 静态资源 404                                    | 确认镜像里 `/usr/share/nginx/html` 有 `index.html` 和 `assets/`                                                    |
| 构建时 `pnpm install --frozen-lockfile` 失败        | 锁文件与 `package.json` 不一致                  | 本地跑 `pnpm install` 后提交新的 `pnpm-lock.yaml`                                                                  |
| 构建报 `ERR_PNPM_ENOENT ... copyfile`               | 网络抖动导致 pnpm store 缓存写入不完整          | 重试 `docker compose build`；反复失败可加 `--no-cache` 或 `docker builder prune`                                   |

排查 WebSocket 是否正常：

```bash
# 1) 期望 400 且 body 为 {"code":0,"message":"Transport unknown"}
#    说明 Nginx 已把请求转给了 server（server 只允许 WebSocket，对 HTTP 轮询请求返回该错误是正常的）
curl -s "http://127.0.0.1/socket.io/?EIO=4&transport=polling"

# 2) 看 server 日志里有没有握手记录
docker compose logs server | grep -E "origin-rejected|listening"

# 3) 真正发起一次 WebSocket 握手（需带一个被允许的 Origin）。
#    curl 的 --http1.1 + Upgrade 头在部分版本上不可靠，用 Node 一行更稳：
docker compose exec server node -e "
  const s = require('http').request({
    host:'127.0.0.1', port:3000, path:'/socket.io/?EIO=4&transport=websocket',
    headers:{ Connection:'Upgrade', Upgrade:'websocket', 'Sec-WebSocket-Version':'13',
              'Sec-WebSocket-Key':'dGhlIHNhbXBsZSBub25jZQ==', Origin:process.env.ORIGIN }
  });
  s.on('upgrade', () => { console.log('UPGRADE OK'); process.exit(0); });
  s.on('response', r => { console.log('HTTP ' + r.statusCode); process.exit(1); });
  s.on('error', e => { console.log('ERR ' + e.message); process.exit(1); });
  s.end();
"
# 把 ORIGIN 换成 .env 里 CORS_ORIGINS 的第一个值：
# docker compose exec -e ORIGIN=https://game.example.com server node -e "..."
```

---

## 九、安全要点

- `.env` 权限 `600`，不提交到 git（`.gitignore` 已排除）。
- `server` 容器以非 root 用户 `app`（uid 1001）运行，`no-new-privileges` 开启。
- 3000 端口不对公网暴露，只在 compose 内部网络。
- `CORS_ORIGINS` 是精确白名单，不要填 `*`。
- 日志会脱敏（不记录 token 和完整载荷），但**不要**把 `LOG_LEVEL=debug` 长期留在生产。

---

## 十、文件清单

| 文件                             | 用途                                          |
| -------------------------------- | --------------------------------------------- |
| `Dockerfile`                     | 多阶段构建，产出 `server` 和 `nginx` 两个目标 |
| `compose.yaml`                   | 两个服务的编排、资源限制、健康检查            |
| `.dockerignore`                  | 缩小构建上下文，排除 `.env` 与本地状态        |
| `deploy/nginx/http.conf`         | HTTP 版 Nginx 配置（首启/冒烟）               |
| `deploy/nginx/https.conf`        | HTTPS 版 Nginx 配置（生产）                   |
| `deploy/.env.production.example` | 生产环境变量模板                              |

---

## 附：不用 Docker 时的等价检查

若排查需要，可在宿主机直接验证构建产物：

```bash
pnpm install --frozen-lockfile
pnpm build
# server/dist/index.js + shared/dist + client/dist
```
