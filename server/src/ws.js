import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81; // FIN + text frame
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

export class WebSocketHub {
  constructor() {
    // Set<{ socket, userId, userDir, deviceId }>
    this.clients = new Set();
  }

  handleUpgrade(req, socket, authSession) {
    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n'
      ].join('\r\n')
    );

    const client = {
      socket,
      userId: authSession.user.id,
      userDir: authSession.user.dir,
      deviceId: authSession.device.id
    };
    this.clients.add(client);

    socket.on('data', (buf) => {
      // 处理 close (0x8) 与 ping (0x9) 控制帧
      const opcode = buf[0] & 0x0f;
      if (opcode === 0x8) {
        socket.end();
      } else if (opcode === 0x9) {
        const pong = Buffer.from([0x8a, 0x00]);
        socket.write(pong);
      }
    });

    const cleanup = () => this.clients.delete(client);
    socket.on('close', cleanup);
    socket.on('error', cleanup);

    this.sendToClient(client, { event: 'connected', userDir: client.userDir, deviceId: client.deviceId });
  }

  sendToClient(client, data) {
    if (client.socket.destroyed) return;
    try {
      client.socket.write(encodeTextFrame(JSON.stringify(data)));
    } catch {
      this.clients.delete(client);
    }
  }

  broadcastToUser(userId, payload) {
    for (const c of this.clients) {
      if (c.userId === userId) this.sendToClient(c, payload);
    }
  }

  broadcastToAll(payload) {
    for (const c of this.clients) {
      this.sendToClient(c, payload);
    }
  }

  disconnectDevice(deviceId) {
    for (const c of this.clients) {
      if (c.deviceId === deviceId) {
        c.socket.end();
        this.clients.delete(c);
      }
    }
  }
}
