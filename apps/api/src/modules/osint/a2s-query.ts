import dgram from 'node:dgram';

export interface A2SServerMatch {
  serverName: string;
  ip: string;
  port: number;
  players: number;
  maxPlayers: number;
  matchedPlayerName?: string;
  durationSec?: number;
}

const A2S_INFO_PAYLOAD = Buffer.from([
  0xff, 0xff, 0xff, 0xff, 0x54, ...Buffer.from('Source Engine Query\0', 'ascii'),
]);

const A2S_PLAYER_PREFIX = Buffer.from([0xff, 0xff, 0xff, 0xff, 0x55]);

function readCString(buf: Buffer, offset: number): [string, number] {
  const end = buf.indexOf(0x00, offset);
  if (end === -1) return [buf.toString('utf8', offset), buf.length];
  return [buf.toString('utf8', offset, end), end + 1];
}

function udpExchange(ip: string, port: number, packet: Buffer, timeoutMs = 1500): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket('udp4');
    const timer = setTimeout(() => {
      try {
        socket.close();
      } catch {
        // ignore close error
      }
      reject(new Error('A2S UDP timeout'));
    }, timeoutMs);

    socket.once('error', (err) => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore close error
      }
      reject(err);
    });

    socket.once('message', (msg) => {
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore close error
      }
      resolve(msg);
    });

    socket.send(packet, port, ip);
  });
}

async function queryA2SWithChallenge(ip: string, port: number, basePacket: Buffer): Promise<Buffer> {
  const res1 = await udpExchange(ip, port, basePacket);
  if (res1.length >= 9 && res1[4] === 0x41) {
    const challenge = res1.subarray(5, 9);
    const retryPacket = Buffer.concat([basePacket, challenge]);
    return udpExchange(ip, port, retryPacket);
  }
  return res1;
}

export async function queryA2SInfoAndPlayer(
  ip: string,
  port: number,
  targetPersonaName?: string,
): Promise<A2SServerMatch | null> {
  try {
    const infoBuf = await queryA2SWithChallenge(ip, port, A2S_INFO_PAYLOAD);
    if (infoBuf.length < 10 || infoBuf[4] !== 0x49) return null;

    let off = 6; // skip header (4) + 'I' (1) + protocol (1)
    const [serverName, next1] = readCString(infoBuf, off);
    off = next1;
    const [, next2] = readCString(infoBuf, off); // map
    off = next2;
    const [, next3] = readCString(infoBuf, off); // folder
    off = next3;
    const [, next4] = readCString(infoBuf, off); // game
    off = next4;
    off += 2; // appId (short)
    const players = infoBuf.readUInt8(off);
    const maxPlayers = infoBuf.readUInt8(off + 1);

    let matchedPlayerName: string | undefined;
    let durationSec: number | undefined;

    if (targetPersonaName) {
      const playerReq = Buffer.concat([A2S_PLAYER_PREFIX, Buffer.from([0xff, 0xff, 0xff, 0xff])]);
      const pBuf = await queryA2SWithChallenge(ip, port, playerReq).catch(() => null);
      if (pBuf && pBuf.length >= 6 && pBuf[4] === 0x44) {
        const count = pBuf.readUInt8(5);
        let pOff = 6;
        const needle = targetPersonaName.trim().toLowerCase();
        for (let i = 0; i < count && pOff < pBuf.length; i++) {
          pOff += 1; // index
          const [pName, afterName] = readCString(pBuf, pOff);
          pOff = afterName;
          if (pOff + 8 > pBuf.length) break;
          pOff += 4; // score
          const dur = pBuf.readFloatLE(pOff);
          pOff += 4;
          if (pName && needle && pName.toLowerCase().includes(needle)) {
            matchedPlayerName = pName;
            durationSec = Math.max(0, Math.round(dur));
            break;
          }
        }
      }
    }

    return {
      serverName,
      ip,
      port,
      players,
      maxPlayers,
      ...(matchedPlayerName ? { matchedPlayerName } : {}),
      ...(durationSec !== undefined ? { durationSec } : {}),
    };
  } catch {
    return null;
  }
}
