import { HealingMemory } from '../../src/healing/healing-memory';
import type { LocatorMemory } from '../../src/memory/locator-memory';
import type { HealingStrategy } from '../../src/healing/types';

interface LookupCall {
  url: string;
  target: string;
}

interface FailureCall {
  url: string;
  target: string;
  locator: string;
}

interface SuccessCall {
  url: string;
  target: string;
  locator: string;
  strategy: string;
}

interface FakeLocatorMemory {
  lookupCalls: LookupCall[];
  failureCalls: FailureCall[];
  successCalls: SuccessCall[];
  clearCalls: number;
  lookupResult: { locator: string } | null;
  lookupError: Error | null;
  recordFailureError: Error | null;
  recordSuccessError: Error | null;
  lookup: (url: string, target: string) => { locator: string } | null;
  recordFailure: (url: string, target: string, locator: string) => void;
  recordSuccess: (url: string, target: string, locator: string, strategy: string) => void;
  clear: () => void;
}

function createFakeLocatorMemory(): FakeLocatorMemory {
  const fake: FakeLocatorMemory = {
    lookupCalls: [],
    failureCalls: [],
    successCalls: [],
    clearCalls: 0,
    lookupResult: null,
    lookupError: null,
    recordFailureError: null,
    recordSuccessError: null,

    lookup(url: string, target: string) {
      fake.lookupCalls.push({ url, target });
      if (fake.lookupError) {
        throw fake.lookupError;
      }
      return fake.lookupResult;
    },

    recordFailure(url: string, target: string, locator: string) {
      fake.failureCalls.push({ url, target, locator });
      if (fake.recordFailureError) {
        throw fake.recordFailureError;
      }
    },

    recordSuccess(url: string, target: string, locator: string, strategy: string) {
      fake.successCalls.push({ url, target, locator, strategy });
      if (fake.recordSuccessError) {
        throw fake.recordSuccessError;
      }
    },

    clear() {
      fake.clearCalls += 1;
    },
  };

  return fake;
}

describe('HealingMemory', () => {
  describe('constructor', () => {
    it('instantiates with default LocatorMemory when no memory instance is provided', () => {
      const memory = new HealingMemory();
      expect(memory).toBeInstanceOf(HealingMemory);
    });
  });

  describe('lookup', () => {
    it('returns null when the memory has no entry', () => {
      const fakeMemory = createFakeLocatorMemory();
      fakeMemory.lookupResult = null;
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      const result = memory.lookup('https://example.com/login', 'Submit button', '#old-btn');

      expect(result).toBeNull();
      expect(fakeMemory.lookupCalls).toEqual([
        { url: 'https://example.com/login', target: 'Submit button' },
      ]);
    });

    it('returns the stored locator when entry exists and differs from failed locator', () => {
      const fakeMemory = createFakeLocatorMemory();
      fakeMemory.lookupResult = { locator: '#healed-btn' };
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      const result = memory.lookup('https://example.com/login', 'Submit button', '#old-btn');

      expect(result).toBe('#healed-btn');
      expect(fakeMemory.lookupCalls).toEqual([
        { url: 'https://example.com/login', target: 'Submit button' },
      ]);
    });

    it('returns null when the stored locator equals the failed one', () => {
      const fakeMemory = createFakeLocatorMemory();
      fakeMemory.lookupResult = { locator: '#broken-btn' };
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      const result = memory.lookup('https://example.com/login', 'Submit button', '#broken-btn');

      expect(result).toBeNull();
      expect(fakeMemory.lookupCalls).toEqual([
        { url: 'https://example.com/login', target: 'Submit button' },
      ]);
    });

    it('returns null when stored locator and failed locator differ only by surrounding whitespace', () => {
      const fakeMemory = createFakeLocatorMemory();
      fakeMemory.lookupResult = { locator: '  #broken-btn  ' };
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      const result = memory.lookup('https://example.com/login', 'Submit button', '#broken-btn');

      expect(result).toBeNull();

      fakeMemory.lookupResult = { locator: '#broken-btn' };
      const resultWithWhitespace = memory.lookup(
        'https://example.com/login',
        'Submit button',
        '   #broken-btn   '
      );

      expect(resultWithWhitespace).toBeNull();
      expect(fakeMemory.lookupCalls).toEqual([
        { url: 'https://example.com/login', target: 'Submit button' },
        { url: 'https://example.com/login', target: 'Submit button' },
      ]);
    });

    it('returns null and does not throw when the memory lookup throws', () => {
      const fakeMemory = createFakeLocatorMemory();
      fakeMemory.lookupError = new Error('Database lookup failed');
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      let result: string | null = 'sentinel';
      expect(() => {
        result = memory.lookup('https://example.com/login', 'Submit button', '#old-btn');
      }).not.toThrow();

      expect(result).toBeNull();
      expect(fakeMemory.lookupCalls).toEqual([
        { url: 'https://example.com/login', target: 'Submit button' },
      ]);
    });
  });

  describe('recordHealed', () => {
    it('calls recordFailure with the trimmed failed locator when it is non-empty', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com/login',
        'Submit button',
        '#healed-btn',
        '  #broken-btn  ',
        'attribute_match'
      );

      expect(fakeMemory.failureCalls).toEqual([
        {
          url: 'https://example.com/login',
          target: 'Submit button',
          locator: '#broken-btn',
        },
      ]);
      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com/login',
          target: 'Submit button',
          locator: '#healed-btn',
          strategy: 'id',
        },
      ]);
    });

    it('does not call recordFailure when failed locator is empty string', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com/login',
        'Submit button',
        '#healed-btn',
        '',
        'attribute_match'
      );

      expect(fakeMemory.failureCalls).toHaveLength(0);
      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com/login',
          target: 'Submit button',
          locator: '#healed-btn',
          strategy: 'id',
        },
      ]);
    });

    it('does not call recordFailure when failed locator contains only whitespace', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com/login',
        'Submit button',
        '#healed-btn',
        '     ',
        'attribute_match'
      );

      expect(fakeMemory.failureCalls).toHaveLength(0);
      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com/login',
          target: 'Submit button',
          locator: '#healed-btn',
          strategy: 'id',
        },
      ]);
    });

    it('calls recordSuccess with trimmed healed locator', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com/login',
        'Submit button',
        '   button.submit-primary   ',
        '#broken-btn',
        'attribute_match'
      );

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com/login',
          target: 'Submit button',
          locator: 'button.submit-primary',
          strategy: 'css',
        },
      ]);
    });

    it('maps strategy to "llm" when strategy is "llm_fallback" regardless of locator pattern', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com',
        'Button 1',
        '#id-btn',
        '#old-btn',
        'llm_fallback'
      );
      memory.recordHealed(
        'https://example.com',
        'Button 2',
        'button[role="button"]',
        '#old-btn',
        'llm_fallback'
      );
      memory.recordHealed(
        'https://example.com',
        'Button 3',
        'text=Submit',
        '#old-btn',
        'llm_fallback'
      );

      expect(fakeMemory.successCalls).toEqual([
        { url: 'https://example.com', target: 'Button 1', locator: '#id-btn', strategy: 'llm' },
        { url: 'https://example.com', target: 'Button 2', locator: 'button[role="button"]', strategy: 'llm' },
        { url: 'https://example.com', target: 'Button 3', locator: 'text=Submit', strategy: 'llm' },
      ]);
    });

    it('maps strategy to "id" when healed locator starts with "#"', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com',
        'Submit button',
        '#submit-action',
        '#broken-btn',
        'attribute_match'
      );

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Submit button',
          locator: '#submit-action',
          strategy: 'id',
        },
      ]);
    });

    it('maps strategy to "role" when healed locator contains "role="', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com',
        'Submit button',
        'button[role="button"]',
        '#broken-btn',
        'role_match'
      );

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Submit button',
          locator: 'button[role="button"]',
          strategy: 'role',
        },
      ]);
    });

    it('maps strategy to "text" when healed locator contains "text="', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com',
        'Submit button',
        'button[text="Submit Application"]',
        '#broken-btn',
        'text_match'
      );

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Submit button',
          locator: 'button[text="Submit Application"]',
          strategy: 'text',
        },
      ]);
    });

    it('maps strategy to "aria_label" when healed locator contains "aria-label"', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com',
        'Close button',
        'button[aria-label="Close dialog"]',
        '#broken-btn',
        'attribute_match'
      );

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Close button',
          locator: 'button[aria-label="Close dialog"]',
          strategy: 'aria_label',
        },
      ]);
    });

    it('maps strategy to "placeholder" when healed locator contains "placeholder"', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com',
        'Search input',
        'input[placeholder="Search articles..."]',
        '#broken-input',
        'attribute_match'
      );

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Search input',
          locator: 'input[placeholder="Search articles..."]',
          strategy: 'placeholder',
        },
      ]);
    });

    it('maps strategy to "css" when no specific pattern matches', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.recordHealed(
        'https://example.com',
        'Card container',
        'div.card > .body-content',
        '#broken-card',
        'semantic_grounding'
      );

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Card container',
          locator: 'div.card > .body-content',
          strategy: 'css',
        },
      ]);
    });

    it('does not throw when memory.recordFailure throws', () => {
      const fakeMemory = createFakeLocatorMemory();
      fakeMemory.recordFailureError = new Error('Database write failure');
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      expect(() => {
        memory.recordHealed(
          'https://example.com',
          'Submit button',
          '#healed-btn',
          '#broken-btn',
          'attribute_match'
        );
      }).not.toThrow();

      expect(fakeMemory.failureCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Submit button',
          locator: '#broken-btn',
        },
      ]);
      expect(fakeMemory.successCalls).toHaveLength(0);
    });

    it('does not throw when memory.recordSuccess throws', () => {
      const fakeMemory = createFakeLocatorMemory();
      fakeMemory.recordSuccessError = new Error('Database write success failure');
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      expect(() => {
        memory.recordHealed(
          'https://example.com',
          'Submit button',
          '#healed-btn',
          '',
          'attribute_match'
        );
      }).not.toThrow();

      expect(fakeMemory.successCalls).toEqual([
        {
          url: 'https://example.com',
          target: 'Submit button',
          locator: '#healed-btn',
          strategy: 'id',
        },
      ]);
    });
  });

  describe('clear', () => {
    it('calls clear on the underlying memory', () => {
      const fakeMemory = createFakeLocatorMemory();
      const memory = new HealingMemory(fakeMemory as unknown as LocatorMemory);

      memory.clear();

      expect(fakeMemory.clearCalls).toBe(1);
    });
  });
});
