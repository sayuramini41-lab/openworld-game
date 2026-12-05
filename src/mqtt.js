// The few MQTT 3.1.1 packets co-op needs (pure JS, testable in node): connect, subscribe, publish (QoS 0), ping.
const te = new TextEncoder(), td = new TextDecoder();
const join = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };
const str = s => { const b = te.encode(s); return join([[b.length >> 8, b.length & 255], b]); };
function packet(first, ...body) {
  const b = join(body), len = [];
  let n = b.length;
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; len.push(d); } while (n);
  return join([[first], len, b]);
}
export const connectPacket = clientId => packet(0x10, str('MQTT'), [4, 2, 0, 60], str(clientId));   // clean session, keep alive 60 s
export const subscribePacket = topic => packet(0x82, [0, 1], str(topic), [0]);
export const publishPacket = (topic, payload) => packet(0x30, str(topic), payload);
export const PING = new Uint8Array([0xc0, 0]);

// feed it the bytes as they arrive; calls on({ type: 'connack' | 'suback' | 'publish' | 'other', ... }) per whole packet
export function createParser(on, limit = 20000) {
  let buf = new Uint8Array(0);
  return bytes => {
    buf = join([buf, bytes]);
    for (;;) {
      let len = 0, mul = 1, i = 1, d;
      do {
        if (i >= buf.length) return;
        d = buf[i++]; len += (d & 127) * mul; mul *= 128;
        if (i > 5) { buf = new Uint8Array(0); return; }
      } while (d & 128);
      if (len > limit) { buf = new Uint8Array(0); throw new Error('mqtt packet too large'); }
      if (buf.length < i + len) return;
      const type = buf[0] >> 4, qos = (buf[0] >> 1) & 3, body = buf.slice(i, i + len);
      buf = buf.slice(i + len);
      if (type === 2) on({ type: 'connack', ok: body[1] === 0 });
      else if (type === 9) on({ type: 'suback', ok: body[2] !== 128 });
      else if (type === 3) {
        const n = (body[0] << 8) | body[1], start = 2 + n + (qos ? 2 : 0);
        on({ type: 'publish', topic: td.decode(body.subarray(2, 2 + n)), payload: body.subarray(start) });
      } else on({ type: 'other' });
    }
  };
}
