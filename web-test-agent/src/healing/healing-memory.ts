import { LocatorMemory } from '../memory/locator-memory';
import { getLogger } from '../logger';
import { HealingStrategy } from './types';

// ============================================================
// Healing Memory – web-test-agent / src/healing/healing-memory.ts
// Manages historical locator persistence and updates for healed elements.
// ============================================================

const log = getLogger('healing-memory');

export class HealingMemory {
  private readonly memory: LocatorMemory;

  constructor(memory?: LocatorMemory) {
    this.memory = memory ?? new LocatorMemory();
  }

  /**
   * Looks up a previously learned locator for the target and URL.
   * Ensures the candidate does not equal the known failed locator.
   */
  lookup(url: string, targetDescription: string, failedLocator: string): string | null {
    try {
      const entry = this.memory.lookup(url, targetDescription);
      if (!entry) return null;

      // Do not reuse the locator that just failed
      if (entry.locator.trim() === failedLocator.trim()) {
        log.debug(
          { event: 'memory_candidate_matches_failed', locator: entry.locator },
          'Locator found in memory is identical to failed locator, ignoring'
        );
        return null;
      }

      return entry.locator;
    } catch (err) {
      log.warn({ event: 'healing_memory_lookup_error', error: String(err) }, 'Failed to lookup healing memory');
      return null;
    }
  }

  /**
   * Persists the newly healed locator into memory and flags the old broken locator as failed.
   */
  recordHealed(
    url: string,
    targetDescription: string,
    healedLocator: string,
    failedLocator: string,
    strategy: HealingStrategy
  ): void {
    try {
      // 1. Mark old locator as failed
      if (failedLocator && failedLocator.trim().length > 0) {
        this.memory.recordFailure(url, targetDescription, failedLocator.trim());
      }

      // 2. Map healing strategy to LocatorMemory strategy type ('id' | 'role' | 'text' | 'placeholder' | 'aria_label' | 'css' | 'xpath' | 'llm')
      let mappedStrategy: 'id' | 'role' | 'text' | 'placeholder' | 'aria_label' | 'css' | 'xpath' | 'llm' = 'css';
      if (strategy === 'llm_fallback') {
        mappedStrategy = 'llm';
      } else if (healedLocator.startsWith('#')) {
        mappedStrategy = 'id';
      } else if (healedLocator.includes('role=')) {
        mappedStrategy = 'role';
      } else if (healedLocator.includes('text=')) {
        mappedStrategy = 'text';
      } else if (healedLocator.includes('aria-label')) {
        mappedStrategy = 'aria_label';
      } else if (healedLocator.includes('placeholder')) {
        mappedStrategy = 'placeholder';
      }

      // 3. Record new healed locator as success
      this.memory.recordSuccess(url, targetDescription, healedLocator.trim(), mappedStrategy);

      log.info(
        {
          event: 'healing_memory_updated',
          url,
          target: targetDescription,
          oldLocator: failedLocator,
          newLocator: healedLocator,
        },
        `Updated LocatorMemory: healed "${targetDescription}" -> "${healedLocator}"`
      );
    } catch (err) {
      log.warn({ event: 'healing_memory_record_error', error: String(err) }, 'Failed to record healed locator in memory');
    }
  }

  /**
   * Clears the underlying locator memory table.
   */
  clear(): void {
    this.memory.clear();
  }
}
