/**
 * Unit tests for RaftLog
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { RaftLog } from '../raft-log.js';
import { LogEntry } from '../types.js';

describe('RaftLog', () => {
  let log: RaftLog<string>;

  beforeEach(() => {
    log = new RaftLog<string>();
  });

  describe('Term management', () => {
    it('should initialize with term 0', () => {
      expect(log.getCurrentTerm()).toBe(0);
    });

    it('should update current term', () => {
      log.setCurrentTerm(5);
      expect(log.getCurrentTerm()).toBe(5);
    });

    it('should allow term to increase', () => {
      log.setCurrentTerm(3);
      log.setCurrentTerm(7);
      expect(log.getCurrentTerm()).toBe(7);
    });
  });

  describe('Vote tracking', () => {
    it('should initialize with no vote', () => {
      expect(log.getVotedFor()).toBeNull();
    });

    it('should record vote', () => {
      log.setVotedFor('node1');
      expect(log.getVotedFor()).toBe('node1');
    });

    it('should allow changing vote', () => {
      log.setVotedFor('node1');
      log.setVotedFor('node2');
      expect(log.getVotedFor()).toBe('node2');
    });

    it('should allow clearing vote', () => {
      log.setVotedFor('node1');
      log.setVotedFor(null);
      expect(log.getVotedFor()).toBeNull();
    });
  });

  describe('Log operations', () => {
    it('should start with empty log', () => {
      expect(log.getLastLogIndex()).toBe(0);
      expect(log.getLastLogTerm()).toBe(0);
      expect(log.getAllEntries()).toEqual([]);
    });

    it('should append single entry', () => {
      const entry: LogEntry<string> = { term: 1, index: 1, command: 'set x=1' };
      log.appendEntries([entry]);
      
      expect(log.getLastLogIndex()).toBe(1);
      expect(log.getLastLogTerm()).toBe(1);
      expect(log.getEntry(1)).toEqual(entry);
    });

    it('should append multiple entries', () => {
      const entries: LogEntry<string>[] = [
        { term: 1, index: 1, command: 'set x=1' },
        { term: 1, index: 2, command: 'set y=2' },
        { term: 2, index: 3, command: 'set z=3' },
      ];
      log.appendEntries(entries);
      
      expect(log.getLastLogIndex()).toBe(3);
      expect(log.getLastLogTerm()).toBe(2);
      expect(log.getAllEntries()).toEqual(entries);
    });

    it('should get entry at specific index', () => {
      const entries: LogEntry<string>[] = [
        { term: 1, index: 1, command: 'cmd1' },
        { term: 1, index: 2, command: 'cmd2' },
        { term: 2, index: 3, command: 'cmd3' },
      ];
      log.appendEntries(entries);
      
      expect(log.getEntry(1)?.command).toBe('cmd1');
      expect(log.getEntry(2)?.command).toBe('cmd2');
      expect(log.getEntry(3)?.command).toBe('cmd3');
    });

    it('should return undefined for invalid index', () => {
      expect(log.getEntry(0)).toBeUndefined();
      expect(log.getEntry(1)).toBeUndefined();
      expect(log.getEntry(-1)).toBeUndefined();
    });

    it('should get entries from index', () => {
      const entries: LogEntry<string>[] = [
        { term: 1, index: 1, command: 'cmd1' },
        { term: 1, index: 2, command: 'cmd2' },
        { term: 2, index: 3, command: 'cmd3' },
      ];
      log.appendEntries(entries);
      
      const fromIndex2 = log.getEntriesFrom(2);
      expect(fromIndex2.length).toBe(2);
      expect(fromIndex2[0].command).toBe('cmd2');
      expect(fromIndex2[1].command).toBe('cmd3');
    });

    it('should delete entries from index', () => {
      const entries: LogEntry<string>[] = [
        { term: 1, index: 1, command: 'cmd1' },
        { term: 1, index: 2, command: 'cmd2' },
        { term: 2, index: 3, command: 'cmd3' },
      ];
      log.appendEntries(entries);
      
      log.deleteFrom(2);
      expect(log.getLastLogIndex()).toBe(1);
      expect(log.getEntry(2)).toBeUndefined();
      expect(log.getEntry(3)).toBeUndefined();
    });

    it('should check if entry exists at index with term', () => {
      const entries: LogEntry<string>[] = [
        { term: 1, index: 1, command: 'cmd1' },
        { term: 2, index: 2, command: 'cmd2' },
      ];
      log.appendEntries(entries);
      
      expect(log.hasEntryAtIndex(1, 1)).toBe(true);
      expect(log.hasEntryAtIndex(1, 2)).toBe(false);
      expect(log.hasEntryAtIndex(2, 2)).toBe(true);
      expect(log.hasEntryAtIndex(3, 1)).toBe(false);
    });

    it('should get term at index', () => {
      const entries: LogEntry<string>[] = [
        { term: 1, index: 1, command: 'cmd1' },
        { term: 2, index: 2, command: 'cmd2' },
      ];
      log.appendEntries(entries);
      
      expect(log.getTermAtIndex(1)).toBe(1);
      expect(log.getTermAtIndex(2)).toBe(2);
      expect(log.getTermAtIndex(0)).toBe(0);
      expect(log.getTermAtIndex(3)).toBe(0);
    });
  });

  describe('State persistence', () => {
    it('should get persistent state', () => {
      log.setCurrentTerm(3);
      log.setVotedFor('node1');
      log.appendEntries([{ term: 1, index: 1, command: 'cmd1' }]);
      
      const state = log.getPersistentState();
      expect(state.currentTerm).toBe(3);
      expect(state.votedFor).toBe('node1');
      expect(state.log.length).toBe(1);
    });

    it('should restore state', () => {
      const state = {
        currentTerm: 5,
        votedFor: 'node2' as string | null,
        log: [
          { term: 1, index: 1, command: 'cmd1' },
          { term: 2, index: 2, command: 'cmd2' },
        ],
      };
      
      log.restoreState(state);
      
      expect(log.getCurrentTerm()).toBe(5);
      expect(log.getVotedFor()).toBe('node2');
      expect(log.getLastLogIndex()).toBe(2);
    });
  });
});
