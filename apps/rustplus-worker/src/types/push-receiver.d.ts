declare module '@liamcottle/push-receiver/src/client' {
  import type { EventEmitter } from 'node:events';

  export interface PushReceiverNotification {
    persistentId?: string;
    appData?: Array<{ key?: string; value?: string }>;
  }

  export default class PushReceiverClient extends EventEmitter {
    constructor(androidId: string | number, securityToken: string | number, persistentIds: string[]);
    connect(): Promise<void>;
    destroy(): void;
  }
}
