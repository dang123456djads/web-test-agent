import * as fs from 'fs';
import * as path from 'path';
import { ExperimentScenario, ExperimentScenarioSchema } from './types';
import { getLogger } from '../logger';
import { resolveScenarioPlaceholders } from './project-paths';

// ============================================================
// Scenario Loader – web-test-agent / src/experiment/scenario-loader.ts
// Loads and validates experiment scenario definitions from JSON files.
// "{{DEMO_SITE}}" in a file resolves to this checkout's demo-site folder.
// ============================================================

const log = getLogger('scenario-loader');

export class ScenarioLoader {
  /**
   * Load scenarios from a specific JSON file or directory.
   * recursive: also load the subfolders of a directory (e.g. the
   * experiments/generated-rq3/<specVersion>/<specId>/r<n>/ layout),
   * skipping unfinished "<name>.partial" folders.
   */
  static loadFromPath(targetPath: string, options: { recursive?: boolean } = {}): ExperimentScenario[] {
    const resolvedPath = path.resolve(targetPath);
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`Scenario path does not exist: ${resolvedPath}`);
    }

    const stat = fs.statSync(resolvedPath);
    if (stat.isDirectory()) {
      // *.meta.json are generation sidecars (experiments/generated), not scenarios
      const files = fs
        .readdirSync(resolvedPath)
        .filter((f) => f.endsWith('.json') && !f.endsWith('.meta.json'));
      const allScenarios: ExperimentScenario[] = [];
      for (const file of files) {
        allScenarios.push(...this.loadFile(path.join(resolvedPath, file)));
      }
      if (options.recursive) {
        const subdirs = fs
          .readdirSync(resolvedPath, { withFileTypes: true })
          .filter((d) => d.isDirectory() && !d.name.endsWith('.partial'))
          .map((d) => d.name);
        for (const dir of subdirs) {
          allScenarios.push(...this.loadFromPath(path.join(resolvedPath, dir), options));
        }
      }
      return allScenarios;
    }

    return this.loadFile(resolvedPath);
  }

  /**
   * Parse and validate scenarios from a single JSON file.
   */
  static loadFile(filePath: string): ExperimentScenario[] {
    const rawContent = fs.readFileSync(filePath, 'utf-8');
    let parsedJson: unknown;
    try {
      parsedJson = resolveScenarioPlaceholders(JSON.parse(rawContent));
    } catch (err) {
      throw new Error(`Invalid JSON in scenario file ${filePath}: ${String(err)}`);
    }

    const items = Array.isArray(parsedJson) ? parsedJson : [parsedJson];
    const scenarios: ExperimentScenario[] = [];

    for (const item of items) {
      const validated = ExperimentScenarioSchema.safeParse(item);
      if (!validated.success) {
        log.error(
          { event: 'scenario_validation_failed', file: filePath, errors: validated.error.errors },
          `Scenario validation failed in ${filePath}`
        );
        throw new Error(
          `Validation error in ${filePath}: ${validated.error.errors.map((e) => `${e.path.join('.')}: ${e.message}`).join(', ')}`
        );
      }
      scenarios.push(validated.data);
    }

    log.info(
      { event: 'scenarios_loaded', file: filePath, count: scenarios.length },
      `Loaded ${scenarios.length} scenarios from ${path.basename(filePath)}`
    );

    return scenarios;
  }
}
