/**
 * RaftNode - Complete Raft consensus implementation
 */

import { RaftLog } from './raftLog.js';
import type { RaftTransport } from '../integration/index.js';
import {
  NodeId,
  Term,
  LogIndex,
  RaftState,
  RaftConfig,
  RequestVoteRequest,
  RequestVoteResponse,
  AppendEntriesRequest,
  AppendEntriesResponse,
  RaftRPCRequest,
  RaftRPCResponse,
  LogEntry,
  LeaderState,
  StateMachine,
} from './types.js';

// Timers declaration
declare global {
  function setTimeout(callback: () => void, ms: number): any;
  function clearTimeout(id: any): void;
  function setInterval(callback: () => void, ms: number): any;
  function clearInterval(id: any): void;
}

export class RaftNode<T = any> {
  private nodeId: NodeId;
  private peers: NodeId[];
  private config: RaftConfig;
  
  // Raft state
  private state: RaftState;
  private log: RaftLog<T>;
  private transport: RaftTransport<T>;
  private stateMachine: StateMachine<T>;

  // Volatile state
  private commitIndex: LogIndex;
  private lastApplied: LogIndex;
  private currentLeader: NodeId | null;

  // Leader state (reinitialized after election)
  private leaderState: LeaderState | null;

  // Election state
  private votesReceived: Set<NodeId>;
  private electionTimer: any;
  private heartbeatTimer: any;

  constructor(
    config: RaftConfig,
    transport: RaftTransport<T>,
    stateMachine: StateMachine<T>,
    initialLog?: RaftLog<T>
  ) {
    this.nodeId = config.nodeId;
    this.peers = config.peers;
    this.config = config;
    
    this.state = RaftState.Follower;
    this.log = initialLog ?? new RaftLog<T>();
    this.transport = transport;
    this.stateMachine = stateMachine;

    this.commitIndex = 0;
    this.lastApplied = 0;
    this.currentLeader = null;
    this.leaderState = null;
    this.votesReceived = new Set();
    this.electionTimer = null;
    this.heartbeatTimer = null;
  }

  /**
   * Start the Raft node
   */
  start(): void {
    this.resetElectionTimer();
  }

  /**
   * Stop the Raft node
   */
  stop(): void {
    this.clearElectionTimer();
    this.clearHeartbeatTimer();
  }

  /**
   * Handle incoming RPC requests
   */
  async handleRPC(message: RaftRPCRequest<T>): Promise<RaftRPCResponse> {
    if (message.type === 'RequestVote') {
      return this.handleRequestVote(message);
    } else if (message.type === 'AppendEntries') {
      return this.handleAppendEntries(message);
    }
    throw new Error(`Unknown message type: ${(message as any).type}`);
  }

  /**
   * Submit a command to the cluster (only on leader)
   */
  async submitCommand(command: T): Promise<{ success: boolean; index?: LogIndex }> {
    if (this.state !== RaftState.Leader) {
      return { success: false };
    }

    const entry: LogEntry<T> = {
      term: this.log.getCurrentTerm(),
      index: this.log.getLastLogIndex() + 1,
      command,
    };

    this.log.appendEntries([entry]);
    
    // Immediately send AppendEntries to replicate
    await this.sendAppendEntries();

    return { success: true, index: entry.index };
  }

  /**
   * Get current state
   */
  getState(): RaftState {
    return this.state;
  }

  /**
   * Get current term
   */
  getCurrentTerm(): Term {
    return this.log.getCurrentTerm();
  }

  /**
   * Get current leader
   */
  getCurrentLeader(): NodeId | null {
    return this.currentLeader;
  }

  /**
   * Get commit index
   */
  getCommitIndex(): LogIndex {
    return this.commitIndex;
  }

  /**
   * Handle RequestVote RPC
   */
  private async handleRequestVote(request: RequestVoteRequest): Promise<RequestVoteResponse> {
    const currentTerm = this.log.getCurrentTerm();
    
    // Update term if we see a higher one
    if (request.term > currentTerm) {
      this.stepDown(request.term);
    }

    const response: RequestVoteResponse = {
      type: 'RequestVoteResponse',
      term: this.log.getCurrentTerm(),
      voteGranted: false,
    };

    // Reject if candidate's term is older
    if (request.term < this.log.getCurrentTerm()) {
      return response;
    }

    // Check if we already voted for someone else
    const votedFor = this.log.getVotedFor();
    if (votedFor !== null && votedFor !== request.candidateId) {
      return response;
    }

    // Check if candidate's log is at least as up-to-date as ours
    const lastLogTerm = this.log.getLastLogTerm();
    const lastLogIndex = this.log.getLastLogIndex();

    const candidateLogUpToDate =
      request.lastLogTerm > lastLogTerm ||
      (request.lastLogTerm === lastLogTerm && request.lastLogIndex >= lastLogIndex);

    if (candidateLogUpToDate) {
      this.log.setVotedFor(request.candidateId);
      response.voteGranted = true;
      this.resetElectionTimer();
    }

    return response;
  }

  /**
   * Handle AppendEntries RPC
   */
  private async handleAppendEntries(request: AppendEntriesRequest<T>): Promise<AppendEntriesResponse> {
    const currentTerm = this.log.getCurrentTerm();
    
    const response: AppendEntriesResponse = {
      type: 'AppendEntriesResponse',
      term: this.log.getCurrentTerm(),
      success: false,
    };

    // Reject if leader's term is older
    if (request.term < currentTerm) {
      return response;
    }

    // Update term and step down if necessary
    if (request.term > currentTerm) {
      this.stepDown(request.term);
    } else if (this.state === RaftState.Candidate) {
      // If we're a candidate and see a valid leader, step down
      this.stepDown(request.term);
    }

    // Reset election timer - we heard from leader
    this.resetElectionTimer();
    this.currentLeader = request.leaderId;

    // Check log consistency
    if (request.prevLogIndex > 0) {
      const prevEntry = this.log.getEntry(request.prevLogIndex);
      
      if (!prevEntry || prevEntry.term !== request.prevLogTerm) {
        // Log doesn't contain entry at prevLogIndex with matching term
        return response;
      }
    }

    // Append new entries
    if (request.entries.length > 0) {
      // Delete conflicting entries and append new ones
      let insertIndex = request.prevLogIndex + 1;
      
      for (const entry of request.entries) {
        const existing = this.log.getEntry(insertIndex);
        
        if (existing && existing.term !== entry.term) {
          // Conflict: delete this and all following entries
          this.log.deleteFrom(insertIndex);
        }
        
        if (!this.log.getEntry(insertIndex)) {
          this.log.appendEntries([entry]);
        }
        
        insertIndex++;
      }
    }

    // Update commit index
    if (request.leaderCommit > this.commitIndex) {
      this.commitIndex = Math.min(request.leaderCommit, this.log.getLastLogIndex());
      await this.applyCommittedEntries();
    }

    response.success = true;
    response.matchIndex = request.prevLogIndex + request.entries.length;
    
    return response;
  }

  /**
   * Start election as candidate
   */
  private async startElection(): Promise<void> {
    // Transition to candidate
    this.state = RaftState.Candidate;
    this.log.setCurrentTerm(this.log.getCurrentTerm() + 1);
    this.log.setVotedFor(this.nodeId);
    this.votesReceived = new Set([this.nodeId]);
    this.currentLeader = null;

    // Reset election timer
    this.resetElectionTimer();

    // Send RequestVote to all peers
    const request: RequestVoteRequest = {
      type: 'RequestVote',
      term: this.log.getCurrentTerm(),
      candidateId: this.nodeId,
      lastLogIndex: this.log.getLastLogIndex(),
      lastLogTerm: this.log.getLastLogTerm(),
    };

    const responses = await this.transport.broadcast(this.peers, request);

    // Count votes
    for (let i = 0; i < responses.length; i++) {
      const response = responses[i];
      if (response.type === 'RequestVoteResponse') {
        if (response.term > this.log.getCurrentTerm()) {
          this.stepDown(response.term);
          return;
        }

        if (response.voteGranted && this.state === RaftState.Candidate) {
          this.votesReceived.add(this.peers[i]); // Track which peer voted
        }
      }
    }

    // Check if we won
    const majority = Math.floor((this.peers.length + 1) / 2) + 1;
    if (this.votesReceived.size >= majority && this.state === RaftState.Candidate) {
      this.becomeLeader();
    }
  }

  /**
   * Become leader after winning election
   */
  private becomeLeader(): void {
    this.state = RaftState.Leader;
    this.currentLeader = this.nodeId;
    this.clearElectionTimer();

    // Initialize leader state
    const nextIndex = this.log.getLastLogIndex() + 1;
    this.leaderState = {
      nextIndex: new Map(this.peers.map((peer) => [peer, nextIndex])),
      matchIndex: new Map(this.peers.map((peer) => [peer, 0])),
    };

    // Start sending heartbeats
    this.startHeartbeat();
  }

  /**
   * Step down to follower
   */
  private stepDown(term: Term): void {
    this.log.setCurrentTerm(term);
    this.log.setVotedFor(null);
    this.state = RaftState.Follower;
    this.currentLeader = null;
    this.leaderState = null;
    this.clearHeartbeatTimer();
    this.resetElectionTimer();
  }

  /**
   * Send AppendEntries to all peers (heartbeat or log replication)
   */
  private async sendAppendEntries(): Promise<void> {
    if (this.state !== RaftState.Leader || !this.leaderState) {
      return;
    }

    for (const peer of this.peers) {
      const nextIndex = this.leaderState.nextIndex.get(peer) ?? 1;
      const prevLogIndex = nextIndex - 1;
      const prevLogTerm = prevLogIndex > 0 ? this.log.getTermAtIndex(prevLogIndex) : 0;

      const entries = this.log.getEntriesFrom(nextIndex);

      const request: AppendEntriesRequest<T> = {
        type: 'AppendEntries',
        term: this.log.getCurrentTerm(),
        leaderId: this.nodeId,
        prevLogIndex,
        prevLogTerm,
        entries,
        leaderCommit: this.commitIndex,
      };

      this.transport.send(peer, request).then((response: RaftRPCResponse) => {
        if (response.type === 'AppendEntriesResponse') {
          this.handleAppendEntriesResponse(peer, nextIndex, entries.length, response);
        }
      }).catch(() => {
        // Network error, will retry on next heartbeat
      });
    }
  }

  /**
   * Handle AppendEntries response from follower
   */
  private handleAppendEntriesResponse(
    peer: NodeId,
    sentNextIndex: LogIndex,
    entriesCount: number,
    response: AppendEntriesResponse
  ): void {
    if (this.state !== RaftState.Leader || !this.leaderState) {
      return;
    }

    // Check if we need to step down
    if (response.term > this.log.getCurrentTerm()) {
      this.stepDown(response.term);
      return;
    }

    if (response.success) {
      // Update nextIndex and matchIndex
      const newMatchIndex = sentNextIndex + entriesCount - 1;
      this.leaderState.matchIndex.set(peer, newMatchIndex);
      this.leaderState.nextIndex.set(peer, newMatchIndex + 1);

      // Update commit index
      this.updateCommitIndex();
    } else {
      // Decrement nextIndex and retry
      const currentNextIndex = this.leaderState.nextIndex.get(peer) ?? 1;
      this.leaderState.nextIndex.set(peer, Math.max(1, currentNextIndex - 1));
    }
  }

  /**
   * Update commit index based on majority replication
   */
  private updateCommitIndex(): void {
    if (this.state !== RaftState.Leader || !this.leaderState) {
      return;
    }

    // Find highest index replicated on majority
    const indices = [this.log.getLastLogIndex()];
    for (const matchIndex of this.leaderState.matchIndex.values()) {
      indices.push(matchIndex);
    }
    indices.sort((a, b) => b - a);

    const majority = Math.floor((this.peers.length + 1) / 2);
    const newCommitIndex = indices[majority];

    // Only commit entries from current term
    if (newCommitIndex > this.commitIndex &&
        this.log.getTermAtIndex(newCommitIndex) === this.log.getCurrentTerm()) {
      this.commitIndex = newCommitIndex;
      this.applyCommittedEntries();
    }
  }

  /**
   * Apply committed entries to state machine
   */
  private async applyCommittedEntries(): Promise<void> {
    while (this.lastApplied < this.commitIndex) {
      this.lastApplied++;
      const entry = this.log.getEntry(this.lastApplied);
      if (entry) {
        this.stateMachine.apply(entry.command);
      }
    }
  }

  /**
   * Start heartbeat timer (leader only)
   */
  private startHeartbeat(): void {
    this.clearHeartbeatTimer();
    this.heartbeatTimer = setInterval(() => {
      this.sendAppendEntries();
    }, this.config.heartbeatInterval);
    
    // Send immediate heartbeat
    this.sendAppendEntries();
  }

  /**
   * Reset election timer
   */
  private resetElectionTimer(): void {
    this.clearElectionTimer();
    const timeout = this.randomElectionTimeout();
    this.electionTimer = setTimeout(() => {
      if (this.state !== RaftState.Leader) {
        this.startElection();
      }
    }, timeout);
  }

  /**
   * Clear election timer
   */
  private clearElectionTimer(): void {
    if (this.electionTimer) {
      clearTimeout(this.electionTimer);
      this.electionTimer = null;
    }
  }

  /**
   * Clear heartbeat timer
   */
  private clearHeartbeatTimer(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /**
   * Generate random election timeout
   */
  private randomElectionTimeout(): number {
    const min = this.config.electionTimeoutMin;
    const max = this.config.electionTimeoutMax;
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }
}
