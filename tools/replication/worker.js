'use strict';
// One browser worker of replicate.js: receives jobs over IPC, runs them with the project's own runner,
// sends the records back. It has no LLM: the only "model" is ReplayClient, which returns answers that were
// recorded in the experiment and refuses every request that was not recorded.
const fs = require('fs');
const os = require('os');
const path = require('path');

const REPO = path.resolve(__dirname, '..', '..');
const APP = path.join(REPO, 'web-test-agent');
const TIMEOUT_MS = 3000; // the action timeout of every registered run
const CALLS = path.join(APP, 'reports', 'mutations-v1.7-claude', '_llm-calls.jsonl');

/** Key of a request: everything that was sent to the model */
const requestKey = (r) => JSON.stringify([r.systemPrompt, r.userPrompt, r.temperature ?? null, r.maxTokens ?? null]);

class ReplayClient {
  constructor(lines) {
    this.answers = new Map();
    this.calls = 0;
    for (const line of lines) {
      const c = JSON.parse(line);
      if (c.response && !this.answers.has(requestKey(c.request))) this.answers.set(requestKey(c.request), c.response);
    }
  }
  getEffectiveModel() {
    return 'replay of recorded answers';
  }
  async complete(request) {
    this.calls++;
    const answer = this.answers.get(requestKey(request));
    if (!answer) {
      this.unknown = true; // grounding swallows LLM errors, so the caller checks this flag
      throw new Error('this request was not recorded in the experiment');
    }
    return answer;
  }
}

function start() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'replicate-'));
  process.env.DB_PATH = path.join(tmp, 'run.db'); // before anything opens a database
  process.env.LOG_LEVEL ??= 'error';
  process.chdir(APP);
  const base = require('../baseline-runner/run-baseline.js');
  const h = base.loadHarness();
  const { selectDefects } = require(path.join(APP, 'src/defects/catalog'));
  const { loadDefectScenarios } = require(path.join(APP, 'src/defects/cli'));
  const { runDefectMatrix } = require(path.join(APP, 'src/defects/defect-runner'));
  const { toMutationRecord } = require(path.join(APP, 'src/mutations/mutation-metrics'));
  const { ScenarioLoader } = require(path.join(APP, 'src/experiment/scenario-loader'));
  const replay = new ReplayClient(fs.readFileSync(CALLS, 'utf-8').trim().split('\n'));
  const suite = ScenarioLoader.loadFromPath(path.join(APP, 'experiments/mutations/mutation-suite.json'));
  const specs = base.loadSpecs(path.join(APP, 'experiments/baseline-independent'));

  const kinds = {
    /** One generated scenario: clean page, then each listed defect */
    async scenario({ dir, scenarioId, defects }) {
      const scenario = loadDefectScenarios(path.join(APP, dir)).find((s) => s.id === scenarioId);
      const records = await runDefectMatrix([scenario], defects.length ? selectDefects(defects) : [], {
        llmTracker: null, configurations: ['baseline'], repeat: 1, runner: { timeoutMs: TIMEOUT_MS, llmClient: null },
      });
      return records.map((r) => ({ cell: `${scenarioId}|${r.defectId ?? ''}`, ...r }));
    },
    /** One UI change in one RQ2 condition */
    async mutation({ mutationId, configuration, withReplay }) {
      const scenario = suite.find((s) => s.mutation === mutationId);
      const before = replay.calls;
      replay.unknown = false;
      const runner = new h.ExperimentRunner({ timeoutMs: TIMEOUT_MS, llmClient: withReplay ? replay : null });
      const [result] = await runner.runScenario(scenario, [configuration]);
      if (replay.unknown) throw new Error(`${mutationId}: the page led to a request that was not recorded in the experiment`);
      const r = toMutationRecord(result, scenario.testCase.steps.length, 1, { calls: replay.calls - before, errors: 0 });
      return [{ cell: mutationId, ...r }];
    },
    /** One module of the author's suite under some defects or UI changes (null = clean page) */
    async author({ scenarioId, field, ids }) {
      const spec = specs.find((s) => s.id === scenarioId);
      const out = [];
      for (const id of ids) {
        const r = await base.runOne(h, spec, { startUrl: h.DEMO_SITE_URL, timeoutMs: TIMEOUT_MS, runTimeoutMs: 60000, headless: true, screenshotDir: path.join(tmp, 'screenshots'), defect: field === 'defectId' ? id : null, mutation: field === 'mutationId' ? id : null });
        out.push({ cell: `${scenarioId}|${id ?? ''}`, scenarioId, [field]: id, repeat: 1, ...r });
      }
      return out;
    },
  };

  process.on('message', async (job) => {
    if (job === 'stop') {
      process.exitCode = 0;
      process.disconnect();
      return;
    }
    try {
      process.send({ job: job.no, records: await kinds[job.kind](job) });
    } catch (err) {
      process.send({ job: job.no, error: String(err?.stack ?? err) });
    }
  });
  process.send({ ready: true });
}

if (require.main === module) start();
module.exports = { ReplayClient, requestKey };
