/**
 * Unit Tests – LogStreamManager (src/server/log-stream.ts)
 *
 * Verifies structured JSON log capturing, per-run buffering,
 * SSE replay to late-connecting clients, run completion handling,
 * error resilience, and process.stdout hook behavior.
 */

import type { Response } from 'express';
import { logStreamManager, type LogEntry } from '../../src/server/log-stream';

interface FakeResponse {
  chunks: string[];
  ended: boolean;
  handlers: Record<string, Array<() => void>>;
  shouldThrowOnWrite: boolean;
  write: (chunk: any) => boolean;
  end: () => void;
  on: (event: string, handler: () => void) => FakeResponse;
  emitClose: () => void;
}

function createFakeResponse(): FakeResponse {
  const handlers: Record<string, Array<() => void>> = {};
  const fake: FakeResponse = {
    chunks: [],
    ended: false,
    handlers,
    shouldThrowOnWrite: false,
    write(chunk: any) {
      if (fake.shouldThrowOnWrite) {
        throw new Error('SSE write failed');
      }
      fake.chunks.push(typeof chunk === 'string' ? chunk : chunk.toString('utf8'));
      return true;
    },
    end() {
      fake.ended = true;
    },
    on(event: string, handler: () => void) {
      if (!handlers[event]) {
        handlers[event] = [];
      }
      handlers[event].push(handler);
      return fake;
    },
    emitClose() {
      const closeHandlers = handlers['close'] ?? [];
      for (const handler of closeHandlers) {
        handler();
      }
    },
  };
  return fake;
}

describe('logStreamManager', () => {
  it('buffers entries per run and pushes them to registered clients', () => {
    const runId1 = 'test-run-addlog-1';
    const runId2 = 'test-run-addlog-2';

    const client1 = createFakeResponse();
    logStreamManager.registerClient(runId1, client1 as unknown as Response);

    const entry1: LogEntry = {
      time: '2026-11-08T01:00:00.000Z',
      level: 'info',
      module: 'system',
      msg: 'Log message for run 1',
    };
    logStreamManager.addLog(runId1, entry1);

    const entry2: LogEntry = {
      time: '2026-11-08T01:00:01.000Z',
      level: 'debug',
      module: 'runner',
      msg: 'Log message for run 2 before client connects',
    };
    // Adding log for runId2 when no client is registered yet
    logStreamManager.addLog(runId2, entry2);

    expect(client1.chunks.length).toBe(2);
    expect(client1.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId: runId1 })}\n\n`);
    expect(client1.chunks[1]).toBe(`data: ${JSON.stringify(entry1)}\n\n`);

    // Now register client for runId2; it should replay entry2
    const client2 = createFakeResponse();
    logStreamManager.registerClient(runId2, client2 as unknown as Response);

    expect(client2.chunks.length).toBe(2);
    expect(client2.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId: runId2 })}\n\n`);
    expect(client2.chunks[1]).toBe(`data: ${JSON.stringify(entry2)}\n\n`);
  });

  it('replays buffered logs in order to a client connecting to a running run, keeping it registered until close', () => {
    const runId = 'test-run-register-active';

    // Call setActiveRun twice to test branch where runBuffers already has runId
    logStreamManager.setActiveRun(runId);
    logStreamManager.setActiveRun(runId);

    const entryA: LogEntry = {
      time: '2026-11-08T01:10:00.000Z',
      level: 'info',
      module: 'planner',
      msg: 'Step A planned',
    };
    const entryB: LogEntry = {
      time: '2026-11-08T01:10:01.000Z',
      level: 'info',
      module: 'executor',
      msg: 'Step B executing',
    };
    logStreamManager.addLog(runId, entryA);
    logStreamManager.addLog(runId, entryB);

    const client = createFakeResponse();
    // Test with runRecord having status 'running'
    logStreamManager.registerClient(runId, client as unknown as Response, { status: 'running', reportPath: null });

    expect(client.chunks.length).toBe(3);
    expect(client.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId })}\n\n`);
    expect(client.chunks[1]).toBe(`data: ${JSON.stringify(entryA)}\n\n`);
    expect(client.chunks[2]).toBe(`data: ${JSON.stringify(entryB)}\n\n`);
    expect(client.ended).toBe(false);

    // Register a second client on the same run to test sseClients.has(runId) === true branch
    const clientSecond = createFakeResponse();
    logStreamManager.registerClient(runId, clientSecond as unknown as Response, null);
    expect(clientSecond.chunks.length).toBe(3);

    // Live push while registered
    const entryC: LogEntry = {
      time: '2026-11-08T01:10:02.000Z',
      level: 'info',
      module: 'executor',
      msg: 'Step C completed',
    };
    logStreamManager.addLog(runId, entryC);

    expect(client.chunks.length).toBe(4);
    expect(client.chunks[3]).toBe(`data: ${JSON.stringify(entryC)}\n\n`);
    expect(clientSecond.chunks.length).toBe(4);
    expect(clientSecond.chunks[3]).toBe(`data: ${JSON.stringify(entryC)}\n\n`);

    // Client closes connection
    client.emitClose();

    // Subsequent log must not be written to closed client
    const entryD: LogEntry = {
      time: '2026-11-08T01:10:03.000Z',
      level: 'warn',
      module: 'system',
      msg: 'Post close event',
    };
    logStreamManager.addLog(runId, entryD);

    expect(client.chunks.length).toBe(4);
    expect(clientSecond.chunks.length).toBe(5);
  });

  it('replays buffered logs and sends run_complete frame before ending when registered with completed or failed status', () => {
    // 1. Completed run
    const runIdComp = 'test-run-record-completed';
    const entryComp: LogEntry = {
      time: '2026-11-08T01:20:00.000Z',
      level: 'info',
      module: 'test-runner',
      msg: 'Test suite passed',
    };
    logStreamManager.addLog(runIdComp, entryComp);

    const clientComp = createFakeResponse();
    logStreamManager.registerClient(runIdComp, clientComp as unknown as Response, {
      status: 'completed',
      reportPath: '/reports/run-comp/report.html',
    });

    expect(clientComp.chunks.length).toBe(3);
    expect(clientComp.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId: runIdComp })}\n\n`);
    expect(clientComp.chunks[1]).toBe(`data: ${JSON.stringify(entryComp)}\n\n`);
    expect(clientComp.chunks[2]).toBe(
      `data: ${JSON.stringify({
        event: 'run_complete',
        status: 'completed',
        reportPath: '/reports/run-comp/report.html',
      })}\n\n`
    );
    expect(clientComp.ended).toBe(true);

    // 2. Failed run
    const runIdFail = 'test-run-record-failed';
    const clientFail = createFakeResponse();
    logStreamManager.registerClient(runIdFail, clientFail as unknown as Response, {
      status: 'failed',
      reportPath: null,
    });

    expect(clientFail.chunks.length).toBe(2);
    expect(clientFail.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId: runIdFail })}\n\n`);
    expect(clientFail.chunks[1]).toBe(
      `data: ${JSON.stringify({
        event: 'run_complete',
        status: 'failed',
        reportPath: null,
      })}\n\n`
    );
    expect(clientFail.ended).toBe(true);
  });

  it('completes a run by notifying all subscribers with run_complete, ending them, buffering completion, and clearing activeRunId', () => {
    const runId = 'test-run-complete-flow';
    logStreamManager.setActiveRun(runId);

    const client1 = createFakeResponse();
    const client2 = createFakeResponse();
    logStreamManager.registerClient(runId, client1 as unknown as Response);
    logStreamManager.registerClient(runId, client2 as unknown as Response);

    const reportPath = '/reports/finished/report.html';
    logStreamManager.completeRun(runId, 'completed', reportPath);

    expect(client1.ended).toBe(true);
    expect(client2.ended).toBe(true);
    expect(client1.chunks.length).toBe(2);
    expect(client2.chunks.length).toBe(2);

    const completeFrame = client1.chunks[1];
    expect(client2.chunks[1]).toBe(completeFrame);

    const parsedFrame = JSON.parse(completeFrame.replace(/^data: /, '').trim());
    expect(parsedFrame.event).toBe('run_complete');
    expect(parsedFrame.status).toBe('completed');
    expect(parsedFrame.reportPath).toBe(reportPath);
    expect(parsedFrame.msg).toBe(`Run ${runId} finished with status: completed`);
    expect(typeof parsedFrame.time).toBe('string');

    // Late client registering after completeRun replays the terminal event from buffer
    const lateClient = createFakeResponse();
    logStreamManager.registerClient(runId, lateClient as unknown as Response);
    expect(lateClient.chunks.length).toBe(2);
    expect(lateClient.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId })}\n\n`);
    expect(lateClient.chunks[1]).toBe(completeFrame);

    // Verify activeRunId was cleared when it matched runId:
    // Writes to stdout now are ignored because activeRunId is null
    const stdoutTargetRunId = 'test-active-cleared-target';
    process.stdout.write(JSON.stringify({ module: 'system', msg: 'ignored log after active run cleared' }) + '\n');
    const probeClient = createFakeResponse();
    logStreamManager.registerClient(stdoutTargetRunId, probeClient as unknown as Response);
    expect(probeClient.chunks.length).toBe(1);

    // Test completeRun branch when this.activeRunId !== runId
    const otherRunId = 'test-run-complete-non-active';
    logStreamManager.setActiveRun('still-active-run');
    logStreamManager.completeRun(otherRunId, 'failed', null);
    logStreamManager.setActiveRun(null);
  });

  it('handles a client whose write() throws without stopping other clients during addLog and completeRun', () => {
    const runId = 'test-run-error-handling';

    const clientOk1 = createFakeResponse();
    const clientFailing = createFakeResponse();
    const clientOk2 = createFakeResponse();

    logStreamManager.registerClient(runId, clientOk1 as unknown as Response);
    logStreamManager.registerClient(runId, clientFailing as unknown as Response);
    logStreamManager.registerClient(runId, clientOk2 as unknown as Response);

    // Enable error throwing on the failing client now that initial connection frame was registered
    clientFailing.shouldThrowOnWrite = true;

    const entry: LogEntry = {
      time: '2026-11-08T01:30:00.000Z',
      level: 'info',
      module: 'worker',
      msg: 'Resilience test message',
    };
    logStreamManager.addLog(runId, entry);

    expect(clientOk1.chunks.length).toBe(2);
    expect(clientOk1.chunks[1]).toBe(`data: ${JSON.stringify(entry)}\n\n`);
    expect(clientOk2.chunks.length).toBe(2);
    expect(clientOk2.chunks[1]).toBe(`data: ${JSON.stringify(entry)}\n\n`);

    // completeRun should also survive the failing client
    logStreamManager.completeRun(runId, 'failed', null);

    expect(clientOk1.ended).toBe(true);
    expect(clientOk2.ended).toBe(true);
    expect(clientOk1.chunks.length).toBe(3);
    expect(clientOk2.chunks.length).toBe(3);
  });

  it('captures structured JSON logs matching module or event via process.stdout hook and ignores other writes', () => {
    const runId = 'test-run-stdout-hook';
    logStreamManager.setActiveRun(runId);

    // 1. Plain text without braces
    process.stdout.write('Plain text log line without json syntax\n');

    // 2. Starts with '{' but does not end with '}'
    process.stdout.write('{ partial json not closing\n');

    // 3. Starts with '{' and ends with '}' but invalid JSON
    process.stdout.write('{ invalid: json: broken }\n');

    // 4. Valid JSON with neither module nor event
    process.stdout.write(JSON.stringify({ unhandled: 'property', count: 10 }) + '\n');

    // 5. Valid JSON with module and explicit fields
    const validLogWithModule = {
      time: '2026-11-08T01:40:00.000Z',
      level: 'warn',
      module: 'crawler',
      msg: 'Anchor tag not found',
      customData: { retries: 2 },
    };
    process.stdout.write(JSON.stringify(validLogWithModule) + '\n');

    // 6. Valid JSON with event only (tests defaults: module 'system', level 'info', msg '')
    const validLogWithEvent = {
      event: 'agent_decision',
      action: 'click',
    };
    process.stdout.write(JSON.stringify(validLogWithEvent) + '\n');

    // 7. Valid JSON passed as Buffer (tests chunk.toString('utf8'))
    const validBufferLog = {
      module: 'network',
      msg: 'Request dispatched',
    };
    process.stdout.write(Buffer.from(JSON.stringify(validBufferLog) + '\n'));

    // 8. Deactivate active run and write valid log (should be ignored because activeRunId is null)
    logStreamManager.setActiveRun(null);
    process.stdout.write(JSON.stringify({ module: 'system', msg: 'Written while active run is null' }) + '\n');

    // Verify through what a later client replays from the buffer
    const lateClient = createFakeResponse();
    logStreamManager.registerClient(runId, lateClient as unknown as Response);

    // Initial connected frame + 3 captured logs = 4 frames
    expect(lateClient.chunks.length).toBe(4);
    expect(lateClient.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId })}\n\n`);

    // Frame 1: validLogWithModule preserved exactly
    expect(lateClient.chunks[1]).toBe(`data: ${JSON.stringify(validLogWithModule)}\n\n`);

    // Frame 2: validLogWithEvent defaults applied
    const parsedEventFrame = JSON.parse(lateClient.chunks[2].replace(/^data: /, '').trim());
    expect(parsedEventFrame.event).toBe('agent_decision');
    expect(parsedEventFrame.module).toBe('system');
    expect(parsedEventFrame.level).toBe('info');
    expect(parsedEventFrame.msg).toBe('');
    expect(parsedEventFrame.action).toBe('click');
    expect(typeof parsedEventFrame.time).toBe('string');

    // Frame 3: validBufferLog from Buffer chunk
    const parsedBufferFrame = JSON.parse(lateClient.chunks[3].replace(/^data: /, '').trim());
    expect(parsedBufferFrame.module).toBe('network');
    expect(parsedBufferFrame.msg).toBe('Request dispatched');
    expect(parsedBufferFrame.level).toBe('info');
    expect(typeof parsedBufferFrame.time).toBe('string');
  });

  it('covers re-hooking idempotent guard and completeRun without active clients', () => {
    // Calling hookStdout when already hooked exercises the guard branch
    (logStreamManager as any).hookStdout();

    const guardRunId = 'test-run-hook-idempotent';
    logStreamManager.setActiveRun(guardRunId);

    const logMsg = 'guard-idempotent-log-entry';
    process.stdout.write(JSON.stringify({ module: 'worker', msg: logMsg }) + '\n');

    const guardClient = createFakeResponse();
    logStreamManager.registerClient(guardRunId, guardClient as unknown as Response);

    const matchingFrames = guardClient.chunks.filter((chunk) => {
      try {
        const parsed = JSON.parse(chunk.replace(/^data: /, '').trim());
        return parsed.msg === logMsg;
      } catch {
        return false;
      }
    });
    expect(guardClient.chunks.length).toBe(2);
    expect(matchingFrames.length).toBe(1);
    expect(guardClient.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId: guardRunId })}\n\n`);

    const parsedReplayed = JSON.parse(guardClient.chunks[1].replace(/^data: /, '').trim());
    expect(parsedReplayed.module).toBe('worker');
    expect(parsedReplayed.msg).toBe(logMsg);

    // completeRun on a runId that has no registered clients
    const emptyClientsRunId = 'test-run-no-clients';
    logStreamManager.completeRun(emptyClientsRunId, 'failed', null);

    const client = createFakeResponse();
    logStreamManager.registerClient(emptyClientsRunId, client as unknown as Response);

    expect(client.chunks.length).toBe(2);
    expect(client.chunks[0]).toBe(`data: ${JSON.stringify({ event: 'connected', runId: emptyClientsRunId })}\n\n`);
    const endFrame = JSON.parse(client.chunks[1].replace(/^data: /, '').trim());
    expect(endFrame.event).toBe('run_complete');
    expect(endFrame.status).toBe('failed');
    expect(endFrame.reportPath).toBeNull();
    expect(endFrame.msg).toBe(`Run ${emptyClientsRunId} finished with status: failed`);

    logStreamManager.setActiveRun(null);
  });
});
