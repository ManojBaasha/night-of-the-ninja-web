import { Server, type Connection, type WSMessage } from 'partyserver';
import {
  RoomHost,
  type ConnectionMeta,
  type RoomConnection,
  type RoomStorageAdapter,
} from './room-host.js';

function wrapConnection(conn: Connection<ConnectionMeta | null>): RoomConnection {
  return {
    id: conn.id,
    send: (payload) => conn.send(payload),
    close: (code, reason) => conn.close(code, reason),
    getMeta: () => conn.state ?? null,
    setMeta: (meta) => {
      conn.setState(meta);
    },
  };
}

export class GameRoom extends Server {
  static options = {
    hibernate: true,
  };

  private host: RoomHost | null = null;

  private getHost(): RoomHost {
    if (!this.host) {
      const storage: RoomStorageAdapter = {
        get: <T>(key: string) => this.ctx.storage.get<T>(key),
        put: <T>(key: string, value: T) => this.ctx.storage.put(key, value),
        setAlarm: (timestampMs: number) => this.ctx.storage.setAlarm(timestampMs),
        deleteAlarm: () => this.ctx.storage.deleteAlarm(),
      };
      this.host = new RoomHost({
        roomCode: this.name.toUpperCase(),
        storage,
        getConnections: () =>
          Array.from(this.getConnections<ConnectionMeta | null>()).map(wrapConnection),
      });
    }
    return this.host;
  }

  async onStart(): Promise<void> {
    await this.getHost().ensureLoaded();
  }

  async onConnect(connection: Connection<ConnectionMeta | null>): Promise<void> {
    await this.getHost().onConnect(wrapConnection(connection));
  }

  async onMessage(
    connection: Connection<ConnectionMeta | null>,
    message: WSMessage,
  ): Promise<void> {
    const raw =
      typeof message === 'string'
        ? message
        : new TextDecoder().decode(message as ArrayBuffer);
    await this.getHost().onMessage(wrapConnection(connection), raw);
  }

  async onClose(connection: Connection<ConnectionMeta | null>): Promise<void> {
    await this.getHost().onClose(wrapConnection(connection));
  }

  async onAlarm(): Promise<void> {
    await this.getHost().onAlarm();
  }
}
