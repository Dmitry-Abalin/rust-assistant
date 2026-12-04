declare module '@liamcottle/rustplus.js' {
  import type { EventEmitter } from 'node:events';

  export interface RustPlusBroadcast {
    teamMessage?: {
      message?: {
        steamId?: { toString(): string } | string;
        name?: string;
        message?: string;
        time?: number;
      };
    };
    entityChanged?: {
      entityId?: number;
      payload?: {
        value?: boolean;
      };
    };
  }

  export interface RustPlusMessage {
    broadcast?: RustPlusBroadcast;
  }

  export default class RustPlus extends EventEmitter {
    constructor(
      server: string,
      port: number | string,
      playerId: string,
      playerToken: string | number,
      useFacepunchProxy?: boolean,
    );
    connect(): void;
    disconnect(): void;
    sendRequestAsync(request: Record<string, unknown>, timeoutMs?: number): Promise<Record<string, unknown>>;
    getInfo(callback?: (msg: unknown) => void): void;
    getTime(callback?: (msg: unknown) => void): void;
    getMapMarkers(callback?: (msg: unknown) => void): void;
    getTeamInfo(callback?: (msg: unknown) => void): void;
    getEntityInfo(entityId: number | string, callback?: (msg: unknown) => void): void;
    turnSmartSwitchOn(entityId: number | string, callback?: (msg: unknown) => void): void;
    turnSmartSwitchOff(entityId: number | string, callback?: (msg: unknown) => void): void;
    sendTeamMessage(message: string, callback?: (msg: unknown) => void): void;
  }
}
