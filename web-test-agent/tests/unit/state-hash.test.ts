import { createHash } from 'crypto';
import { computeStateHash } from '../../src/explorer/state-hash';

describe('Unit Tests: computeStateHash (src/explorer/state-hash.ts)', () => {
  it('1. should return a 64-character lowercase hex SHA-256 hash of the exact normalized payload', () => {
    const hash = computeStateHash('https://app.test/page', 'main-content', 'Dashboard');
    const expected = createHash('sha256')
      .update('url:https://app.test/page#title:Dashboard#body:main-content', 'utf8')
      .digest('hex');

    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(expected);
  });

  it('2. should trim and lowercase the URL so padded uppercase and clean lowercase URLs match', () => {
    const hashPaddedUpper = computeStateHash('  HTTPS://App.Test/Page ', 'body-content', 'Title');
    const hashCleanLower = computeStateHash('https://app.test/page', 'body-content', 'Title');
    const expected = createHash('sha256')
      .update('url:https://app.test/page#title:Title#body:body-content', 'utf8')
      .digest('hex');

    expect(hashPaddedUpper).toBe(hashCleanLower);
    expect(hashPaddedUpper).toBe(expected);
  });

  it('3. should trim the title and default title to an empty string when omitted', () => {
    const hashOmitted = computeStateHash('https://app.test/page', 'body-content');
    const hashEmpty = computeStateHash('https://app.test/page', 'body-content', '');
    const hashWhitespace = computeStateHash('https://app.test/page', 'body-content', '   ');
    const expectedEmptyTitle = createHash('sha256')
      .update('url:https://app.test/page#title:#body:body-content', 'utf8')
      .digest('hex');

    expect(hashOmitted).toBe(hashEmpty);
    expect(hashOmitted).toBe(hashWhitespace);
    expect(hashOmitted).toBe(expectedEmptyTitle);

    const hashTrimmedTitle = computeStateHash('https://app.test/page', 'body-content', '  My Page  ');
    const hashExactTitle = computeStateHash('https://app.test/page', 'body-content', 'My Page');
    const expectedTrimmedTitle = createHash('sha256')
      .update('url:https://app.test/page#title:My Page#body:body-content', 'utf8')
      .digest('hex');

    expect(hashTrimmedTitle).toBe(hashExactTitle);
    expect(hashTrimmedTitle).toBe(expectedTrimmedTitle);
  });

  it('4. should trim string content and sort and join array content with pipe', () => {
    const unsorted = ['b', 'a'];
    const sorted = ['a', 'b'];

    const hashUnsortedArray = computeStateHash('https://app.test/page', unsorted, 'Title');
    const hashSortedArray = computeStateHash('https://app.test/page', sorted, 'Title');
    const hashStringExact = computeStateHash('https://app.test/page', 'a|b', 'Title');
    const hashStringPadded = computeStateHash('https://app.test/page', '  a|b  ', 'Title');
    const expected = createHash('sha256')
      .update('url:https://app.test/page#title:Title#body:a|b', 'utf8')
      .digest('hex');

    expect(hashUnsortedArray).toBe(hashSortedArray);
    expect(hashUnsortedArray).toBe(hashStringExact);
    expect(hashStringPadded).toBe(hashStringExact);
    expect(hashUnsortedArray).toBe(expected);
    expect(unsorted).toEqual(['b', 'a']);
  });

  it('5. should produce different hashes when content, title, or URL path differs', () => {
    const baseHash = computeStateHash('https://app.test/page1', ['a', 'b'], 'Title A');
    const diffUrlHash = computeStateHash('https://app.test/page2', ['a', 'b'], 'Title A');
    const diffTitleHash = computeStateHash('https://app.test/page1', ['a', 'b'], 'Title B');
    const diffArrayContentHash = computeStateHash('https://app.test/page1', ['a', 'c'], 'Title A');
    const diffStringContentHash = computeStateHash('https://app.test/page1', 'different-body', 'Title A');

    expect(baseHash).not.toBe(diffUrlHash);
    expect(baseHash).not.toBe(diffTitleHash);
    expect(baseHash).not.toBe(diffArrayContentHash);
    expect(baseHash).not.toBe(diffStringContentHash);
  });
});
