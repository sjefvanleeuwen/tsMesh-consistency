/**
 * Tests for OR-Set CRDT
 */

import { describe, it, expect } from 'vitest';
import { ORSet } from '../orSet.js';

describe('ORSet', () => {
  it('should start empty', () => {
    const set = new ORSet<string>();
    expect(set.values()).toEqual([]);
  });

  it('should add elements', () => {
    const set = new ORSet<string>();
    set.add('apple');
    set.add('banana');
    
    expect(set.has('apple')).toBe(true);
    expect(set.has('banana')).toBe(true);
    expect(set.values()).toHaveLength(2);
  });

  it('should remove elements', () => {
    const set = new ORSet<string>();
    set.add('apple');
    set.add('banana');
    set.remove('apple');
    
    expect(set.has('apple')).toBe(false);
    expect(set.has('banana')).toBe(true);
    expect(set.values()).toEqual(['banana']);
  });

  it('should return false for non-existent elements', () => {
    const set = new ORSet<string>();
    expect(set.has('nonexistent')).toBe(false);
  });

  it('should handle add-remove-add sequence', () => {
    const set = new ORSet<string>();
    const tag1 = set.add('apple', 'tag1');
    set.remove('apple');
    const tag2 = set.add('apple', 'tag2');
    
    expect(set.has('apple')).toBe(true);
    expect(tag1).not.toBe(tag2);
  });

  it('should merge two sets with union of elements', () => {
    const set1 = new ORSet<string>();
    set1.add('apple', 'tag1');
    set1.add('banana', 'tag2');

    const set2 = new ORSet<string>();
    set2.add('cherry', 'tag3');
    set2.add('date', 'tag4');

    set1.merge(set2);
    
    expect(set1.has('apple')).toBe(true);
    expect(set1.has('banana')).toBe(true);
    expect(set1.has('cherry')).toBe(true);
    expect(set1.has('date')).toBe(true);
    expect(set1.values()).toHaveLength(4);
  });

  it('should handle concurrent add operations', () => {
    const set1 = new ORSet<string>();
    const set2 = new ORSet<string>();

    // Both add same element concurrently
    set1.add('apple', 'tag1');
    set2.add('apple', 'tag2');

    set1.merge(set2);
    
    expect(set1.has('apple')).toBe(true);
    expect(set1.values()).toEqual(['apple']);
  });

  it('should implement add-wins semantics', () => {
    const set1 = new ORSet<string>();
    const set2 = new ORSet<string>();

    // set1: add apple
    set1.add('apple', 'tag1');

    // set2: add apple, then remove it
    set2.add('apple', 'tag1');
    set2.remove('apple');

    // set1: add apple again with new tag (concurrent with remove)
    set1.add('apple', 'tag2');

    // Merge - add should win
    set1.merge(set2);
    
    expect(set1.has('apple')).toBe(true);
  });

  it('should be idempotent - merging same state twice has no effect', () => {
    const set1 = new ORSet<string>();
    set1.add('apple', 'tag1');

    const set2 = new ORSet<string>();
    set2.add('apple', 'tag1');

    set1.merge(set2);
    const firstValues = [...set1.values()].sort();

    set1.merge(set2);
    const secondValues = [...set1.values()].sort();

    expect(firstValues).toEqual(secondValues);
  });

  it('should be commutative - merge order does not matter', () => {
    const set1a = new ORSet<string>();
    set1a.add('apple', 'tag1');

    const set1b = new ORSet<string>();
    set1b.add('apple', 'tag1');

    const set2 = new ORSet<string>();
    set2.add('banana', 'tag2');

    const set3 = new ORSet<string>();
    set3.add('cherry', 'tag3');

    // Merge in order: 1 <- 2 <- 3
    set1a.merge(set2);
    set1a.merge(set3);

    // Merge in order: 1 <- 3 <- 2
    set1b.merge(set3);
    set1b.merge(set2);

    const values1a = [...set1a.values()].sort();
    const values1b = [...set1b.values()].sort();

    expect(values1a).toEqual(values1b);
  });

  it('should handle remove of non-existent element gracefully', () => {
    const set = new ORSet<string>();
    set.remove('nonexistent');
    
    expect(set.has('nonexistent')).toBe(false);
    expect(set.values()).toEqual([]);
  });

  it('should preserve multiple tags per element', () => {
    const set = new ORSet<string>();
    set.add('apple', 'tag1');
    set.add('apple', 'tag2');
    set.add('apple', 'tag3');
    
    const state = set.getState();
    const appleTags = state.elements.find(([val]) => val === 'apple')?.[1];
    
    expect(appleTags).toHaveLength(3);
    expect(appleTags).toContain('tag1');
    expect(appleTags).toContain('tag2');
    expect(appleTags).toContain('tag3');
  });

  it('should handle complex concurrent scenario', () => {
    // Three replicas
    const set1 = new ORSet<string>();
    const set2 = new ORSet<string>();
    const set3 = new ORSet<string>();

    // Concurrent operations
    set1.add('apple', 'tag1');
    set2.add('apple', 'tag2');
    set2.add('banana', 'tag3');
    set3.add('cherry', 'tag4');
    set3.remove('apple'); // Tries to remove but doesn't have it yet

    // Gossip - everyone merges with everyone
    set1.merge(set2);
    set1.merge(set3);
    set2.merge(set1);
    set2.merge(set3);
    set3.merge(set1);
    set3.merge(set2);

    // All should converge
    const values1 = [...set1.values()].sort();
    const values2 = [...set2.values()].sort();
    const values3 = [...set3.values()].sort();

    expect(values1).toEqual(values2);
    expect(values2).toEqual(values3);
    expect(values1).toContain('apple'); // Add-wins
    expect(values1).toContain('banana');
    expect(values1).toContain('cherry');
  });

  it('should support different data types', () => {
    const numberSet = new ORSet<number>();
    numberSet.add(1);
    numberSet.add(2);
    numberSet.add(3);
    
    expect(numberSet.has(1)).toBe(true);
    expect(numberSet.values()).toHaveLength(3);
  });

  it('should get state snapshot', () => {
    const set = new ORSet<string>();
    set.add('apple', 'tag1');
    set.add('banana', 'tag2');
    set.remove('banana');

    const state = set.getState();
    
    expect(state.elements).toHaveLength(2);
    expect(state.removed).toContain('tag2');
  });
});
