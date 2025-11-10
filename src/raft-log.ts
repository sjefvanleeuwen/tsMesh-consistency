/**
 * RaftLog - manages the replicated log with persistence
 */

import { LogEntry, LogIndex, Term, PersistentState } from './types.js';

export class RaftLog<T = any> {
  private state: PersistentState<T>;

  constructor(initialState?: Partial<PersistentState<T>>) {
    this.state = {
      currentTerm: initialState?.currentTerm ?? 0,
      votedFor: initialState?.votedFor ?? null,
      log: initialState?.log ?? [],
    };
  }

  /**
   * Get current term
   */
  getCurrentTerm(): Term {
    return this.state.currentTerm;
  }

  /**
   * Set current term (must persist)
   */
  setCurrentTerm(term: Term): void {
    this.state.currentTerm = term;
    this.persist();
  }

  /**
   * Get voted for candidate in current term
   */
  getVotedFor(): string | null {
    return this.state.votedFor;
  }

  /**
   * Set voted for (must persist)
   */
  setVotedFor(candidateId: string | null): void {
    this.state.votedFor = candidateId;
    this.persist();
  }

  /**
   * Get log entry at index (1-indexed)
   */
  getEntry(index: LogIndex): LogEntry<T> | undefined {
    if (index < 1 || index > this.state.log.length) {
      return undefined;
    }
    return this.state.log[index - 1];
  }

  /**
   * Get all log entries
   */
  getAllEntries(): LogEntry<T>[] {
    return [...this.state.log];
  }

  /**
   * Get entries starting from index (1-indexed)
   */
  getEntriesFrom(startIndex: LogIndex): LogEntry<T>[] {
    if (startIndex < 1) {
      return [];
    }
    return this.state.log.slice(startIndex - 1);
  }

  /**
   * Get last log index (0 if empty)
   */
  getLastLogIndex(): LogIndex {
    return this.state.log.length;
  }

  /**
   * Get last log term (0 if empty)
   */
  getLastLogTerm(): Term {
    const lastEntry = this.state.log[this.state.log.length - 1];
    return lastEntry?.term ?? 0;
  }

  /**
   * Append entries to log
   */
  appendEntries(entries: LogEntry<T>[]): void {
    this.state.log.push(...entries);
    this.persist();
  }

  /**
   * Delete entries from index onwards (for conflict resolution)
   */
  deleteFrom(index: LogIndex): void {
    if (index < 1) {
      return;
    }
    this.state.log = this.state.log.slice(0, index - 1);
    this.persist();
  }

  /**
   * Check if log contains entry at index with term
   */
  hasEntryAtIndex(index: LogIndex, term: Term): boolean {
    const entry = this.getEntry(index);
    return entry !== undefined && entry.term === term;
  }

  /**
   * Get term of entry at index (0 if not exists)
   */
  getTermAtIndex(index: LogIndex): Term {
    const entry = this.getEntry(index);
    return entry?.term ?? 0;
  }

  /**
   * Get full persistent state (for snapshotting/testing)
   */
  getPersistentState(): PersistentState<T> {
    return {
      currentTerm: this.state.currentTerm,
      votedFor: this.state.votedFor,
      log: [...this.state.log],
    };
  }

  /**
   * Restore from persistent state
   */
  restoreState(state: PersistentState<T>): void {
    this.state = {
      currentTerm: state.currentTerm,
      votedFor: state.votedFor,
      log: [...state.log],
    };
  }

  /**
   * Persist state to storage (stub for now, can add file/db persistence)
   */
  private persist(): void {
    // In production, this would write to disk or database
    // For now, state is kept in memory
  }
}
