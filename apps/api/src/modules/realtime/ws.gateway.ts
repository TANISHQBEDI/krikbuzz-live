import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { MatchStateMessage } from '@krikbuzz/shared';
import { type WebSocket, WebSocketServer } from 'ws';
import { AppConfig } from '../../config/app-config.js';
import { FeedService } from '../feed/feed.service.js';
import { FanConnection } from './fan-connection.js';
import { Hub } from './hub.js';
import { ReplaySource } from './replay-source.js';

const WS_PATH = '/ws';
const HEARTBEAT_MS = 25_000;

/**
 * Plain WebSocket endpoint `GET /ws?matchId=<id>&since=<seq>` on the same HTTP server as the REST API.
 * (Not Socket.IO: the contract is plain JSON frames.)
 *
 * Connect: validate → register with the hub (live messages start queuing) → send match_state → replay balls with
 * seq > since → live. Without `since`, the connection is live-only.
 */
@Injectable()
export class WsGateway implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger(WsGateway.name);
  private wss: WebSocketServer | undefined;
  private heartbeat: NodeJS.Timeout | undefined;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly config: AppConfig,
    private readonly hub: Hub,
    private readonly source: ReplaySource,
    private readonly feed: FeedService,
  ) {}

  onApplicationBootstrap(): void {
    const server = this.adapterHost.httpAdapter.getHttpServer() as import('node:http').Server;
    this.wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 4 * 1024 });
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      void this.onUpgrade(req, socket, head);
    });
    this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS).unref();
    this.log.log(`WebSocket endpoint ready at ${WS_PATH}?matchId=<id>&since=<seq>`);
  }

  onApplicationShutdown(): void {
    clearInterval(this.heartbeat);
    // 1012 = service restart: clients reconnect (to another instance) and replay from their last seq.
    for (const conn of this.hub.connections()) conn.ws.close(1012, 'server restarting');
    this.wss?.close();
  }

  private async onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== WS_PATH) return reject(socket, 404, 'not_found', 'Unknown WebSocket path.');

    const matchId = url.searchParams.get('matchId');
    if (!matchId) return reject(socket, 400, 'validation_failed', 'matchId is required.');

    const sinceRaw = url.searchParams.get('since');
    const since = sinceRaw === null || sinceRaw === '' ? null : Number(sinceRaw);
    if (since !== null && (!Number.isInteger(since) || since < 0)) {
      return reject(socket, 400, 'validation_failed', 'since must be a non-negative integer.');
    }

    let state: MatchStateMessage;
    try {
      const match = await this.feed.getMatch(matchId);
      state = {
        type: 'match_state',
        matchId,
        cycle: match.cycle,
        innings: match.innings,
        nextOver: match.nextOver.over,
        status: match.status,
        lastSeq: match.lastSeq,
      };
    } catch {
      return reject(socket, 404, 'match_not_found', `No match with id "${matchId}".`);
    }

    this.wss!.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws, matchId, since, state));
  }

  private onConnection(ws: WebSocket, matchId: string, since: number | null, state: MatchStateMessage): void {
    const conn = new FanConnection(ws, matchId, since, this.source, {
      replayLimit: this.config.ws.replayLimit,
      pageSize: 500,
      highWaterBytes: this.config.ws.maxBufferedBytes / 2,
    });
    this.hub.add(conn); // 1. subscribe first: live messages queue inside the connection
    ws.on('pong', () => (conn.alive = true));
    ws.on('close', () => this.hub.remove(conn));
    ws.on('error', () => ws.terminate());
    ws.on('message', () => undefined); // the server→client stream is the whole contract; ignore input
    void conn.start(JSON.stringify(state)); // 2. replay, 3. live
  }

  /** Detects half-open sockets (common on mobile networks) and frees them. */
  private beat(): void {
    for (const conn of this.hub.connections()) {
      if (!conn.alive) {
        conn.ws.terminate();
        continue;
      }
      conn.alive = false;
      conn.ws.ping();
    }
  }
}

function reject(socket: Duplex, status: number, error: string, message: string): void {
  const body = JSON.stringify({ error, message });
  const reason = status === 404 ? 'Not Found' : 'Bad Request';
  socket.end(
    `HTTP/1.1 ${status} ${reason}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\nConnection: close\r\n\r\n${body}`,
  );
}
