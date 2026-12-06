/**
 * Zero-dependency RFC 6455 WebSocket Server over Node.js http/https.
 * Supports text frames, ping/pong, close frames, masking validation,
 * and strict maxPayloadBytes enforcement.
 */

import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

export class WsSocket extends EventEmitter {
  constructor(socket, maxPayloadBytes = 256 * 1024) {
    super();
    this.socket = socket;
    this.maxPayloadBytes = maxPayloadBytes;
    this.readyState = 1; // OPEN
    this.buffer = Buffer.alloc(0);

    socket.on("data", (chunk) => this.handleData(chunk));
    socket.on("close", () => {
      if (this.readyState !== 3) {
        this.readyState = 3;
        this.emit("close");
      }
    });
    socket.on("error", (err) => {
      this.emit("error", err);
    });
  }

  send(text) {
    if (this.readyState !== 1) return;
    const buf = Buffer.from(String(text), "utf8");
    this.socket.write(encodeWsFrame(0x1, buf));
  }

  ping() {
    if (this.readyState !== 1) return;
    this.socket.write(encodeWsFrame(0x9, Buffer.alloc(0)));
  }

  close(code = 1000, reason = "") {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    const reasonBuf = Buffer.from(reason.slice(0, 120), "utf8");
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    try {
      this.socket.write(encodeWsFrame(0x8, payload));
    } catch {}
    this.readyState = 3;
    this.socket.destroy();
  }

  handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (!masked) {
        this.close(1002, "Client frames must be masked");
        return;
      }

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(this.maxPayloadBytes)) {
          this.close(1009, "Payload too large");
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > this.maxPayloadBytes) {
        this.close(1009, "Payload too large");
        return;
      }

      const totalLen = offset + 4 + payloadLen;
      if (this.buffer.length < totalLen) return;

      const maskKey = this.buffer.subarray(offset, offset + 4);
      const maskedData = this.buffer.subarray(offset + 4, totalLen);
      this.buffer = this.buffer.subarray(totalLen);

      const unmasked = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i += 1) {
        unmasked[i] = maskedData[i] ^ maskKey[i % 4];
      }

      if (opcode === 0x8) {
        this.close(1000, "Client closed");
        return;
      }
      if (opcode === 0x9) {
        if (this.readyState === 1) {
          this.socket.write(encodeWsFrame(0xA, unmasked));
        }
        continue;
      }
      if (opcode === 0xA) {
        this.emit("pong");
        continue;
      }
      if (opcode === 0x1) {
        this.emit("message", unmasked.toString("utf8"));
      }
    }
  }
}

export function attachWsUpgradeHandler(server, opts = {}) {
  const expectedPath = opts.path || "/ws/mcp";
  const maxPayloadBytes = opts.maxPayloadBytes ?? 256 * 1024;
  const onConnection = opts.onConnection;
  const allowedOrigins = Array.isArray(opts.allowedOrigins)
    ? new Set(opts.allowedOrigins.map((o) => String(o).trim()).filter(Boolean))
    : opts.allowedOrigins instanceof Set
      ? opts.allowedOrigins
      : null;

  server.on("upgrade", (req, socket, _head) => {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      if (url.pathname !== expectedPath) {
        socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
        socket.destroy();
        return;
      }
      const origin = req.headers.origin;
      if (origin && allowedOrigins && allowedOrigins.size > 0 && !allowedOrigins.has(origin)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      const key = req.headers["sec-websocket-key"];
      const upgrade = String(req.headers["upgrade"] || "").toLowerCase();
      if (!key || upgrade !== "websocket") {
        socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
        socket.destroy();
        return;
      }

      const accept = createHash("sha1")
        .update(`${key}${WS_GUID}`)
        .digest("base64");

      socket.write(
        [
          "HTTP/1.1 101 Switching Protocols",
          "Upgrade: websocket",
          "Connection: Upgrade",
          `Sec-WebSocket-Accept: ${accept}`,
          "",
          "",
        ].join("\r\n")
      );

      const ws = new WsSocket(socket, maxPayloadBytes);
      onConnection(ws, req);
    } catch {
      socket.destroy();
    }
  });
}
