const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeRemainingLength(length: number): number[] {
  const bytes: number[] = [];
  let x = length;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 0x80;
    bytes.push(encoded);
  } while (x > 0);
  return bytes;
}

export function decodeRemainingLength(
  data: Uint8Array,
  offset: number,
): { length: number; bytesRead: number } | null {
  let multiplier = 1;
  let value = 0;
  let bytesRead = 0;
  while (true) {
    if (offset + bytesRead >= data.length) return null;
    const encoded = data[offset + bytesRead];
    value += (encoded & 0x7f) * multiplier;
    bytesRead++;
    if (bytesRead > 4) {
      throw new Error('Malformed MQTT remaining length');
    }
    if ((encoded & 0x80) === 0) break;
    multiplier *= 128;
  }
  return { length: value, bytesRead };
}

function encodeString(str: string): Uint8Array {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function buildPacket(firstByte: number, body: Uint8Array): Uint8Array {
  const rem = encodeRemainingLength(body.length);
  const out = new Uint8Array(1 + rem.length + body.length);
  out[0] = firstByte;
  out.set(rem, 1);
  out.set(body, 1 + rem.length);
  return out;
}

export interface ConnectOptions {
  clientId: string;
  keepAliveSeconds?: number;
  cleanSession?: boolean;
  will?: {
    topic: string;
    payload: string;
    qos?: 0 | 1;
    retain?: boolean;
  };
}

export function encodeConnectPacket(opts: ConnectOptions): Uint8Array {
  const keepAlive = opts.keepAliveSeconds ?? 25;
  const cleanSession = opts.cleanSession ?? true;
  let flags = cleanSession ? 0x02 : 0x00;
  const payloadParts: Uint8Array[] = [encodeString(opts.clientId)];

  if (opts.will) {
    flags |= 0x04;
    const willQos = opts.will.qos ?? 0;
    flags |= (willQos & 0x03) << 3;
    if (opts.will.retain) flags |= 0x20;
    payloadParts.push(encodeString(opts.will.topic));
    payloadParts.push(encodeString(opts.will.payload));
  }

  const variableHeader = new Uint8Array([
    0x00,
    0x04,
    0x4d, // M
    0x51, // Q
    0x54, // T
    0x54, // T
    0x04, // Protocol level 3.1.1
    flags,
    (keepAlive >> 8) & 0xff,
    keepAlive & 0xff,
  ]);

  return buildPacket(0x10, concatBytes([variableHeader, ...payloadParts]));
}

export function encodeSubscribePacket(packetId: number, topics: string[], qos: 0 | 1 = 0): Uint8Array {
  const parts: Uint8Array[] = [
    new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]),
  ];
  for (const topic of topics) {
    parts.push(encodeString(topic));
    parts.push(new Uint8Array([qos]));
  }
  return buildPacket(0x82, concatBytes(parts));
}

export interface PublishOptions {
  topic: string;
  payload: string;
  qos?: 0 | 1;
  retain?: boolean;
  packetId?: number;
}

export function encodePublishPacket(opts: PublishOptions): Uint8Array {
  const qos = opts.qos ?? 0;
  let firstByte = 0x30;
  if (qos > 0) firstByte |= (qos & 0x03) << 1;
  if (opts.retain) firstByte |= 0x01;

  const parts: Uint8Array[] = [encodeString(opts.topic)];
  if (qos > 0) {
    const id = opts.packetId ?? 1;
    parts.push(new Uint8Array([(id >> 8) & 0xff, id & 0xff]));
  }
  parts.push(textEncoder.encode(opts.payload));
  return buildPacket(firstByte, concatBytes(parts));
}

export function encodePubAckPacket(packetId: number): Uint8Array {
  return buildPacket(0x40, new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]));
}

export function encodePingReqPacket(): Uint8Array {
  return new Uint8Array([0xc0, 0x00]);
}

export function encodeDisconnectPacket(): Uint8Array {
  return new Uint8Array([0xe0, 0x00]);
}

export type DecodedMqttPacket =
  | { type: 'CONNACK'; returnCode: number }
  | { type: 'PUBLISH'; topic: string; payload: string; qos: number; retain: boolean; packetId?: number }
  | { type: 'PUBACK'; packetId: number }
  | { type: 'SUBACK'; packetId: number }
  | { type: 'PINGRESP' }
  | { type: 'OTHER'; packetType: number };

/**
 * Parses as many complete MQTT 3.1.1 packets as possible from `buffer`.
 * Returns decoded packets plus any incomplete trailing bytes for the next chunk.
 */
export function decodeMqttPackets(buffer: Uint8Array): {
  packets: DecodedMqttPacket[];
  rest: Uint8Array;
} {
  const packets: DecodedMqttPacket[] = [];
  let offset = 0;

  while (offset < buffer.length) {
    const firstByte = buffer[offset];
    const packetType = (firstByte >> 4) & 0x0f;
    const decodedLen = decodeRemainingLength(buffer, offset + 1);
    if (!decodedLen) break;

    const totalLen = 1 + decodedLen.bytesRead + decodedLen.length;
    if (offset + totalLen > buffer.length) break;

    const bodyStart = offset + 1 + decodedLen.bytesRead;
    const bodyEnd = bodyStart + decodedLen.length;
    const body = buffer.subarray(bodyStart, bodyEnd);

    if (packetType === 2 && body.length >= 2) {
      packets.push({ type: 'CONNACK', returnCode: body[1] });
    } else if (packetType === 3 && body.length >= 2) {
      const qos = (firstByte >> 1) & 0x03;
      const retain = (firstByte & 0x01) === 1;
      const topicLen = (body[0] << 8) | body[1];
      let cursor = 2 + topicLen;
      const topic = textDecoder.decode(body.subarray(2, cursor));
      let packetId: number | undefined;
      if (qos > 0 && cursor + 2 <= body.length) {
        packetId = (body[cursor] << 8) | body[cursor + 1];
        cursor += 2;
      }
      const payload = textDecoder.decode(body.subarray(cursor));
      packets.push({ type: 'PUBLISH', topic, payload, qos, retain, packetId });
    } else if (packetType === 4 && body.length >= 2) {
      packets.push({ type: 'PUBACK', packetId: (body[0] << 8) | body[1] });
    } else if (packetType === 9 && body.length >= 2) {
      packets.push({ type: 'SUBACK', packetId: (body[0] << 8) | body[1] });
    } else if (packetType === 13) {
      packets.push({ type: 'PINGRESP' });
    } else {
      packets.push({ type: 'OTHER', packetType });
    }

    offset += totalLen;
  }

  return {
    packets,
    rest: offset < buffer.length ? buffer.subarray(offset) : new Uint8Array(0),
  };
}

export const DEFAULT_MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

export type MqttStatus = 'disconnected' | 'connecting' | 'connected';

export interface MqttClientCallbacks {
  onStatus?: (status: MqttStatus, brokerUrl?: string) => void;
  onMessage?: (topic: string, payload: string, retain: boolean) => void;
}

export class MqttWsClient {
  private brokers: string[];
  private brokerIndex = 0;
  private ws: WebSocket | null = null;
  private buffer = new Uint8Array(0);
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private nextPacketId = 1;
  private subscriptions = new Set<string>();
  private status: MqttStatus = 'disconnected';
  private closedByUser = false;
  private connectOpts: ConnectOptions | null = null;
  private callbacks: MqttClientCallbacks;

  constructor(brokers: string[], callbacks: MqttClientCallbacks = {}) {
    this.brokers = brokers.length > 0 ? brokers : DEFAULT_MQTT_BROKERS;
    this.callbacks = callbacks;
  }

  getStatus(): MqttStatus {
    return this.status;
  }

  getCurrentBroker(): string {
    return this.brokers[this.brokerIndex % this.brokers.length];
  }

  setBrokers(brokers: string[]): void {
    this.brokers = brokers.length > 0 ? brokers : DEFAULT_MQTT_BROKERS;
    this.brokerIndex = 0;
  }

  connect(opts: ConnectOptions, subscriptions: string[] = []): void {
    this.connectOpts = opts;
    this.closedByUser = false;
    subscriptions.forEach((t) => this.subscriptions.add(t));
    this.openSocket();
  }

  reconnectNow(): void {
    if (!this.connectOpts) return;
    this.closedByUser = false;
    this.clearTimers();
    this.teardownSocket();
    this.openSocket();
  }

  subscribe(topic: string): void {
    this.subscriptions.add(topic);
    if (this.status === 'connected' && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw(encodeSubscribePacket(this.allocPacketId(), [topic], 0));
    }
  }

  publish(topic: string, payload: string, opts?: { qos?: 0 | 1; retain?: boolean }): boolean {
    if (this.status !== 'connected' || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    const qos = opts?.qos ?? 0;
    const packet = encodePublishPacket({
      topic,
      payload,
      qos,
      retain: opts?.retain ?? false,
      packetId: qos > 0 ? this.allocPacketId() : undefined,
    });
    this.sendRaw(packet);
    return true;
  }

  disconnect(): void {
    this.closedByUser = true;
    this.clearTimers();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(encodeDisconnectPacket());
      } catch {
        // Ignore send errors while closing.
      }
    }
    this.teardownSocket();
    this.setStatus('disconnected');
  }

  private allocPacketId(): number {
    const id = this.nextPacketId;
    this.nextPacketId = this.nextPacketId >= 65535 ? 1 : this.nextPacketId + 1;
    return id;
  }

  private setStatus(status: MqttStatus): void {
    this.status = status;
    this.callbacks.onStatus?.(status, this.getCurrentBroker());
  }

  private sendRaw(bytes: Uint8Array): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(bytes);
    }
  }

  private openSocket(): void {
    if (!this.connectOpts) return;
    this.clearTimers();
    this.teardownSocket();
    this.buffer = new Uint8Array(0);
    this.setStatus('connecting');

    const brokerUrl = this.getCurrentBroker();
    let ws: WebSocket;
    try {
      ws = new WebSocket(brokerUrl, 'mqtt');
    } catch {
      this.scheduleReconnect(true);
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    const connectTimeout = window.setTimeout(() => {
      if (this.ws === ws && this.status === 'connecting') {
        try {
          ws.close();
        } catch {
          // Ignore.
        }
      }
    }, 5500);

    ws.onopen = () => {
      if (this.ws !== ws || !this.connectOpts) return;
      this.sendRaw(encodeConnectPacket(this.connectOpts));
    };

    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      const chunk = new Uint8Array(event.data as ArrayBuffer);
      const merged = new Uint8Array(this.buffer.length + chunk.length);
      merged.set(this.buffer, 0);
      merged.set(chunk, this.buffer.length);

      let result: { packets: DecodedMqttPacket[]; rest: Uint8Array };
      try {
        result = decodeMqttPackets(merged);
      } catch {
        ws.close();
        return;
      }
      this.buffer = new Uint8Array(result.rest);

      for (const packet of result.packets) {
        if (packet.type === 'CONNACK') {
          window.clearTimeout(connectTimeout);
          if (packet.returnCode === 0) {
            this.setStatus('connected');
            if (this.subscriptions.size > 0) {
              this.sendRaw(encodeSubscribePacket(this.allocPacketId(), [...this.subscriptions], 0));
            }
            this.startKeepAlive();
          } else {
            ws.close();
          }
        } else if (packet.type === 'PUBLISH') {
          if (packet.qos === 1 && packet.packetId !== undefined) {
            this.sendRaw(encodePubAckPacket(packet.packetId));
          }
          this.callbacks.onMessage?.(packet.topic, packet.payload, packet.retain);
        }
      }
    };

    ws.onerror = () => {
      // onclose will trigger failover/reconnect.
    };

    ws.onclose = () => {
      window.clearTimeout(connectTimeout);
      if (this.ws !== ws) return;
      this.clearTimers();
      this.ws = null;
      this.setStatus('disconnected');
      if (!this.closedByUser) {
        this.scheduleReconnect(true);
      }
    };
  }

  private startKeepAlive(): void {
    this.stopKeepAlive();
    const ms = Math.max(10, (this.connectOpts?.keepAliveSeconds ?? 25) - 6) * 1000;
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw(encodePingReqPacket());
      }
    }, ms);
  }

  private stopKeepAlive(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(rotateBroker: boolean): void {
    if (this.reconnectTimer !== null || this.closedByUser) return;
    if (rotateBroker) {
      this.brokerIndex = (this.brokerIndex + 1) % this.brokers.length;
    }
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closedByUser) {
        this.openSocket();
      }
    }, 1200);
  }

  private clearTimers(): void {
    this.stopKeepAlive();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private teardownSocket(): void {
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      old.onopen = null;
      old.onmessage = null;
      old.onerror = null;
      old.onclose = null;
      try {
        old.close();
      } catch {
        // Ignore.
      }
    }
  }
}
