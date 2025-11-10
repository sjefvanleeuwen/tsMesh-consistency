/**
 * Unit tests for KeyValueStateMachine
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { KeyValueStateMachine } from '../state-machine.js';

describe('KeyValueStateMachine', () => {
  let stateMachine: KeyValueStateMachine;

  beforeEach(() => {
    stateMachine = new KeyValueStateMachine();
  });

  describe('set operation', () => {
    it('should set a value', () => {
      const result = stateMachine.apply({ type: 'set', key: 'x', value: 10 });
      expect(result.success).toBe(true);
      expect(stateMachine.getState()).toEqual({ x: 10 });
    });

    it('should overwrite existing value', () => {
      stateMachine.apply({ type: 'set', key: 'x', value: 10 });
      stateMachine.apply({ type: 'set', key: 'x', value: 20 });
      expect(stateMachine.getState()).toEqual({ x: 20 });
    });

    it('should set multiple keys', () => {
      stateMachine.apply({ type: 'set', key: 'x', value: 10 });
      stateMachine.apply({ type: 'set', key: 'y', value: 20 });
      stateMachine.apply({ type: 'set', key: 'z', value: 30 });
      expect(stateMachine.getState()).toEqual({ x: 10, y: 20, z: 30 });
    });
  });

  describe('get operation', () => {
    it('should get existing value', () => {
      stateMachine.apply({ type: 'set', key: 'x', value: 42 });
      const result = stateMachine.apply({ type: 'get', key: 'x' });
      expect(result.value).toBe(42);
    });

    it('should return undefined for non-existent key', () => {
      const result = stateMachine.apply({ type: 'get', key: 'nonexistent' });
      expect(result.value).toBeUndefined();
    });
  });

  describe('delete operation', () => {
    it('should delete existing key', () => {
      stateMachine.apply({ type: 'set', key: 'x', value: 10 });
      const result = stateMachine.apply({ type: 'delete', key: 'x' });
      expect(result.success).toBe(true);
      expect(stateMachine.getState()).toEqual({});
    });

    it('should return false when deleting non-existent key', () => {
      const result = stateMachine.apply({ type: 'delete', key: 'nonexistent' });
      expect(result.success).toBe(false);
    });

    it('should not affect other keys', () => {
      stateMachine.apply({ type: 'set', key: 'x', value: 10 });
      stateMachine.apply({ type: 'set', key: 'y', value: 20 });
      stateMachine.apply({ type: 'delete', key: 'x' });
      expect(stateMachine.getState()).toEqual({ y: 20 });
    });
  });

  describe('state management', () => {
    it('should start with empty state', () => {
      expect(stateMachine.getState()).toEqual({});
    });

    it('should maintain state across operations', () => {
      stateMachine.apply({ type: 'set', key: 'a', value: 1 });
      stateMachine.apply({ type: 'set', key: 'b', value: 2 });
      stateMachine.apply({ type: 'delete', key: 'a' });
      stateMachine.apply({ type: 'set', key: 'c', value: 3 });
      
      expect(stateMachine.getState()).toEqual({ b: 2, c: 3 });
    });
  });
});
