# Relay Server - WebSocket 中继服务器

用于 Claude VS Code Mobile Remote 的跨网络连接。
当电脑和手机不在同一网络时，通过此中继服务器转发消息。

## 部署到 Railway

1. 将 `relay/` 目录推送到 GitHub
2. 登录 [Railway](https://railway.app)
3. New Project → Deploy from GitHub Repo
4. 选择你的 repo，设置 Root Directory 为 `relay`
5. 添加环境变量：
   - `PORT` = `37890`
6. 部署完成后，获取公网地址，例如 `wss://your-app.railway.app`

## 部署到 Render

1. 将 `relay/` 目录推送到 GitHub
2. 登录 [Render](https://render.com)
3. New → Web Service
4. 连接 GitHub repo
5. 设置：
   - Root Directory: `relay`
   - Build Command: `npm install`
   - Start Command: `node server.js`
6. 添加环境变量：
   - `PORT` = `37890`
7. 部署完成后获取公网地址

## 本地测试

```bash
cd relay
npm install
PORT=37890 node server.js
```

## 环境变量

| 变量 | 说明 | 默认值 |
|------|------|--------|
| `PORT` | WebSocket 监听端口 | 37890 |
| `AUTH_TOKEN` | 可选，连接认证 token | 空（不认证） |

## 健康检查

访问 `http://<your-host>:<PORT+1>/health` 返回服务器状态：

```json
{
  "status": "ok",
  "desktops": 1,
  "mobiles": 2,
  "uptime": 3600
}
```

## 使用方式

1. 部署中继服务器，获取公网地址（如 `wss://xxx.railway.app`）
2. 在 Desktop Agent 的"跨网络中继模式"设置中输入此地址
3. 二维码会自动包含中继地址
4. 手机扫码后会自动通过中继连接
