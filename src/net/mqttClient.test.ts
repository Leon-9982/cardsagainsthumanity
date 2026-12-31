import { describe, expect, it } from 'vitest';
import {
  decodeMqttPackets,
  decodeRemainingLength,
  encodeConnectPacket,
  encodePingReqPacket,
  encodePublishPacket,
  encodeRemainingLength,
  encodeSubscribePacket,
} from './mqttClient';

describe('MQTT 3.1.1 codec', () => {
  it('encodes and decodes remaining length varints', () => {
    for (const value of [0, 127, 128, 321, 16383, 16384, 2097151]) {
      const encoded = new Uint8Array(encodeRemainingLength(value));
      const decoded = decodeRemainingLength(encoded, 0);
      expect(decoded).toEqual({ length: value, bytesRead: encoded.length });
    }
  });

  it('encodes CONNECT packet with LWT flag and topic', () => {
    const packet = encodeConnectPacket({
      clientId: 'caf-TEST-p1',
      keepAliveSeconds: 20,
      cleanSession: true,
      will: {
        topic: 'cah-v1/TEST/presence/p1',
        payload: '{"online":false}',
        qos: 0,
        retain: false,
      },
    });
    expect(packet[0]).toBe(0x10);
    const decodedStr = new TextDecoder().decode(packet);
    expect(decodedStr).toContain('MQTT');
    expect(decodedStr).toContain('caf-TEST-p1');
    expect(decodedStr).toContain('cah-v1/TEST/presence/p1');
  });

  it('encodes SUBSCRIBE and PINGREQ packets', () => {
    const sub = encodeSubscribePacket(7, ['cah-v1/ABCD/state', 'cah-v1/ABCD/chat'], 0);
    expect(sub[0]).toBe(0x82);
    expect(new TextDecoder().decode(sub)).toContain('cah-v1/ABCD/state');
    expect(encodePingReqPacket()).toEqual(new Uint8Array([0xc0, 0x00]));
  });

  it('round-trips PUBLISH packets with retain & handles chunked/concatenated frames', () => {
    const pub1 = encodePublishPacket({
      topic: 'cah-v1/ABCD/state',
      payload: JSON.stringify({ round: 1, text: 'x'.repeat(200) }),
      qos: 0,
      retain: true,
    });
    const pub2 = encodePublishPacket({
      topic: 'cah-v1/ABCD/reaction',
      payload: '{"emoji":"😂"}',
      qos: 1,
      packetId: 42,
      retain: false,
    });

    const combined = new Uint8Array(pub1.length + pub2.length);
    combined.set(pub1, 0);
    combined.set(pub2, pub1.length);

    // Simulate partial chunk first
    const partial = combined.subarray(0, 15);
    const step1 = decodeMqttPackets(partial);
    expect(step1.packets).toHaveLength(0);
    expect(step1.rest.length).toBe(15);

    // Feed complete buffer
    const step2 = decodeMqttPackets(combined);
    expect(step2.rest.length).toBe(0);
    expect(step2.packets).toHaveLength(2);
    expect(step2.packets[0]).toMatchObject({
      type: 'PUBLISH',
      topic: 'cah-v1/ABCD/state',
      retain: true,
      qos: 0,
    });
    expect(step2.packets[1]).toMatchObject({
      type: 'PUBLISH',
      topic: 'cah-v1/ABCD/reaction',
      retain: false,
      qos: 1,
      packetId: 42,
    });
  });

  it('decodes CONNACK and PINGRESP', () => {
    const connack = new Uint8Array([0x20, 0x02, 0x00, 0x00, 0xd0, 0x00]);
    const res = decodeMqttPackets(connack);
    expect(res.packets).toEqual([
      { type: 'CONNACK', returnCode: 0 },
      { type: 'PINGRESP' },
    ]);
  });
});
