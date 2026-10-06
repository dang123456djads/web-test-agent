import { EventEmitter } from 'events';
import { Response } from 'express';

// ============================================================
// Log Stream Manager – web-test-agent / src/server/log-stream.ts
// Captures structured JSON logs and streams them to SSE clients.
// Buffers logs per runId for late-connecting clients.
// ============================================================

export interface LogEntry {
  time: string;
  level: string;
  module: string;
  event?: string;
  msg: string;
  [key: string]: any;
}

class LogStreamManager extends EventEmitter {
  private runBuffers = new Map<string, LogEntry[]>();
  private activeRunId: string | null = null;
  private sseClients = new Map<string, Set<Response>>();
  private hooked = false;

  constructor() {
    super();
    this.hookStdout();
  }

  /** Marks the currently executing runId so incoming logs are attributed to it. */
  setActiveRun(runId: string | null): void {
    this.activeRunId = runId;
    if (runId && !this.runBuffers.has(runId)) {
      this.runBuffers.set(runId, []);
    }
  }

  /** Intercepts process.stdout.write to capture pino structured logs. */
  private hookStdout(): void {
    if (this.hooked) return;
    this.hooked = true;

    const originalWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk: any, encoding?: any, callback?: any): boolean => {
      originalWrite(chunk, encoding, callback);

      if (!this.activeRunId) return true;

      try {
        const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        const lines = text.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) continue;
          try {
            const parsed = JSON.parse(trimmed);
            if (parsed.module || parsed.event) {
              const entry: LogEntry = {
                time: parsed.time ?? new Date().toISOString(),
                level: parsed.level ?? 'info',
                module: parsed.module ?? 'system',
                event: parsed.event,
                msg: parsed.msg ?? '',
                ...parsed,
              };
              this.addLog(this.activeRunId, entry);
            }
          } catch {}
        }
      } catch {}

      return true;
    };
  }

  /** Records a log entry and pushes it to active SSE connections. */
  addLog(runId: string, entry: LogEntry): void {
    const buffer = this.runBuffers.get(runId) ?? [];
    buffer.push(entry);
    this.runBuffers.set(runId, buffer);

    const clients = this.sseClients.get(runId);
    if (clients) {
      const data = `data: ${JSON.stringify(entry)}\n\n`;
      for (const res of clients) {
        try {
          res.write(data);
        } catch {}
      }
    }
  }

  /** Registers a new SSE client for a run, replaying buffered logs. */
  registerClient(
    runId: string,
    res: Response,
    runRecord?: { status: string; reportPath: string | null } | null
  ): void {
    if (!this.sseClients.has(runId)) {
      this.sseClients.set(runId, new Set());
    }
    const clients = this.sseClients.get(runId)!;
    clients.add(res);

    // Initial connection event
    res.write(`data: ${JSON.stringify({ event: 'connected', runId })}\n\n`);

    // Replay previously buffered logs for late-connecting clients
    const buffer = this.runBuffers.get(runId) ?? [];
    for (const entry of buffer) {
      res.write(`data: ${JSON.stringify(entry)}\n\n`);
    }

    // If run has already completed, send run_complete and close connection
    if (runRecord && (runRecord.status === 'completed' || runRecord.status === 'failed')) {
      res.write(
        `data: ${JSON.stringify({
          event: 'run_complete',
          status: runRecord.status,
          reportPath: runRecord.reportPath,
        })}\n\n`
      );
      res.end();
      clients.delete(res);
      return;
    }

    res.on('close', () => {
      clients.delete(res);
    });
  }

  /** Completes a run, notifies all subscribers with terminal event, and closes streams. */
  completeRun(runId: string, status: 'completed' | 'failed', reportPath: string | null): void {
    const endEvent = {
      event: 'run_complete',
      status,
      reportPath,
      time: new Date().toISOString(),
      msg: `Run ${runId} finished with status: ${status}`,
    };

    const clients = this.sseClients.get(runId);
    if (clients) {
      const data = `data: ${JSON.stringify(endEvent)}\n\n`;
      for (const res of clients) {
        try {
          res.write(data);
          res.end();
        } catch {}
      }
      this.sseClients.delete(runId);
    }

    // Also add to buffer so any subsequent request sees the completion
    const buffer = this.runBuffers.get(runId) ?? [];
    buffer.push(endEvent as any);
    this.runBuffers.set(runId, buffer);

    if (this.activeRunId === runId) {
      this.activeRunId = null;
    }
  }
}

export const logStreamManager = new LogStreamManager();
