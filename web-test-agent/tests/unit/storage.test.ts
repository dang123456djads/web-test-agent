import * as fs from 'fs';
import * as path from 'path';
import { uniqueTempDir } from '../helpers/temp-dir';
import { TestCaseStorage } from '../../src/generator/storage';

describe('TestCaseStorage Path Guard (Deletion Protection)', () => {
  const storage = new TestCaseStorage();

  // (1) Unlink in a normal temporary directory still works
  it('(1) unlink in normal temporary directory succeeds', async () => {
    const tempDir = uniqueTempDir('storage');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }
    const tempFile = path.join(tempDir, 'sample-test.json');
    fs.writeFileSync(tempFile, JSON.stringify({ test: true }), 'utf-8');

    expect(fs.existsSync(tempFile)).toBe(true);
    const result = await storage.delete(tempFile);
    expect(result).toBe(true);
    expect(fs.existsSync(tempFile)).toBe(false);

    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  // (2) Rejected for path in data/generation-runs/
  it('(2) refuses deletion for paths inside data/generation-runs/', async () => {
    const protectedTarget = path.resolve(process.cwd(), 'data/generation-runs/test-dummy.json');
    await expect(storage.delete(protectedTarget)).rejects.toThrow(
      /protected directory/i
    );
  });

  // (3) Rejected for path in experiments/generated/
  it('(3) refuses deletion for paths inside experiments/generated/', async () => {
    const protectedTarget = path.resolve(process.cwd(), 'experiments/generated/test-dummy.json');
    await expect(storage.delete(protectedTarget)).rejects.toThrow(
      /protected directory/i
    );
  });

  // (4) Rejected for traversal paths like data/generation-runs/../generation-runs/x.json
  it('(4) refuses deletion for path with dot-dot traversal into data/generation-runs/', async () => {
    const traversalTarget = 'data/generation-runs/../generation-runs/x.json';
    await expect(storage.delete(traversalTarget)).rejects.toThrow(
      /protected directory/i
    );
  });
});
