// relay/server.js - WebSocket 中继服务器
// 部署到 Railway / Render 等公网平台
// Desktop 和 Mobile 都作为客户端连接到此服务器，由本服务器转发消息

const { WebSocketServer, WebSocket } = require("ws");

const PORT = parseInt(process.env.PORT || "37890", 10);
const AUTH_TOKEN = process.env.AUTH_TOKEN || ""; // 可选认证
const HEARTBEAT_INTERVAL = 30000; // 30s 心跳

// 角色: "desktop" (server role) 或 "mobile" (client role)
// desktop 连接时注册 deviceId
// mobile 连接时指定目标 deviceId

const desktops = new Map(); // deviceId -> ws
const mobiles = new Map(); // clientId -> { ws, targetDeviceId }
let clientCounter = 0;

const wss = new WebSocketServer({ port: PORT, host: "0.0.0.0" });

console.log(`[Relay] WebSocket relay server listening on 0.0.0.0:${PORT}`);

wss.on("connection", (ws, req) => {
  const ip = req.socket.remoteAddress;
  let role = null; // "desktop" | "mobile"
  let deviceId = null;
  let clientId = `relay_${++clientCounter}`;
  let alive = true;

  console.log(`[Relay] New connection from ${ip}, assigned ${clientId}`);

  // 心跳
  const heartbeat = setInterval(() => {
    if (!alive) {
      console.log(`[Relay] Heartbeat timeout: ${clientId}`);
      ws.terminate();
      return;
    }
    alive = false;
    try {
      ws.ping();
    } catch {}
  }, HEARTBEAT_INTERVAL);

  ws.on("pong", () => {
    alive = true;
  });

  ws.on("message", (data) => {
    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      console.log(`[Relay] Invalid JSON from ${clientId}`);
      return;
    }

    // 处理注册消息
    if (msg.type === "relay.register") {
      role = msg.payload?.role; // "desktop" | "mobile"
      deviceId = msg.payload?.deviceId;
      const token = msg.payload?.token;

      // 认证检查
      if (AUTH_TOKEN && token !== AUTH_TOKEN) {
        ws.send(
          JSON.stringify({
            type: "relay.error",
            payload: { code: "AUTH_FAILED", message: "认证失败" },
          })
        );
        ws.close();
        return;
      }

      if (role === "desktop" && deviceId) {
        // Desktop 注册
        const existing = desktops.get(deviceId);
        if (existing && existing.readyState === WebSocket.OPEN) {
          existing.close();
        }
        desktops.set(deviceId, ws);
        console.log(`[Relay] Desktop registered: ${deviceId}`);
        console.log(`[Relay] Total desktops: ${desktops.size}`);
        ws.send(
          JSON.stringify({
            type: "relay.registered",
            payload: { role: "desktop", deviceId },
          })
        );
      } else if (role === "mobile" && deviceId) {
        // Mobile 注册，指定目标 deviceId
        mobiles.set(clientId, { ws, targetDeviceId: deviceId });
        console.log(`[Relay] Mobile ${clientId} targeting device: ${deviceId}`);
        console.log(`[Relay] Total mobiles: ${mobiles.size}`);
        console.log(`[Relay] Registered desktops: ${Array.from(desktops.keys()).join(', ')}`);

        // 检查目标 desktop 是否在线
        const targetDesktop = desktops.get(deviceId);
        if (targetDesktop && targetDesktop.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: "relay.desktop_online",
              payload: { deviceId },
            })
          );
          // 通知 desktop 有 mobile 连接
          targetDesktop.send(
            JSON.stringify({
              type: "relay.mobile_connected",
              payload: { clientId },
            })
          );
        } else {
          ws.send(
            JSON.stringify({
              type: "relay.desktop_offline",
              payload: { deviceId },
            })
          );
        }
      }
      return;
    }

    // 转发消息
    if (role === "desktop") {
      // Desktop → 转发给所有连接到此 deviceId 的 mobile
      for (const [cid, entry] of mobiles) {
        if (
          entry.targetDeviceId === deviceId &&
          entry.ws.readyState === WebSocket.OPEN
        ) {
          // 添加 clientId 信息以便 desktop 知道是谁发的
          const forwarded = { ...msg, clientId: cid };
          entry.ws.send(JSON.stringify(forwarded));
        }
      }
    } else if (role === "mobile") {
      // Mobile → 转发给对应的 desktop
      const entry = mobiles.get(clientId);
      if (entry) {
        const targetDesktop = desktops.get(entry.targetDeviceId);
        if (targetDesktop && targetDesktop.readyState === WebSocket.OPEN) {
          // 添加 clientId 信息
          const forwarded = { ...msg, clientId };
          targetDesktop.send(JSON.stringify(forwarded));
        } else {
          ws.send(
            JSON.stringify({
              type: "relay.error",
              payload: { code: "DESKTOP_OFFLINE", message: "电脑端离线" },
            })
          );
        }
      }
    }
  });

  ws.on("close", () => {
    clearInterval(heartbeat);
    console.log(`[Relay] Disconnected: ${clientId} (role=${role})`);

    if (role === "desktop" && deviceId) {
      desktops.delete(deviceId);
      // 通知所有连接的 mobile
      for (const [cid, entry] of mobiles) {
        if (
          entry.targetDeviceId === deviceId &&
          entry.ws.readyState === WebSocket.OPEN
        ) {
          entry.ws.send(
            JSON.stringify({
              type: "relay.desktop_offline",
              payload: { deviceId },
            })
          );
        }
      }
    } else if (role === "mobile") {
      const entry = mobiles.get(clientId);
      if (entry) {
        // 通知 desktop
        const targetDesktop = desktops.get(entry.targetDeviceId);
        if (targetDesktop && targetDesktop.readyState === WebSocket.OPEN) {
          targetDesktop.send(
            JSON.stringify({
              type: "relay.mobile_disconnected",
              payload: { clientId },
            })
          );
        }
      }
      mobiles.delete(clientId);
    }
  });

  ws.on("error", (err) => {
    console.error(`[Relay] Error on ${clientId}:`, err.message);
  });
});

// 状态接口
const http = require("http");
const statusServer = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        status: "ok",
        desktops: desktops.size,
        mobiles: mobiles.size,
        uptime: process.uptime(),
      })
    );
  } else {
    res.writeHead(404);
    res.end("Not Found");
  }
});

statusServer.listen(PORT + 1, () => {
  console.log(`[Relay] Health check on port ${PORT + 1}`);
});
