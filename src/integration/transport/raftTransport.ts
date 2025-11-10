/**
 * Raft Transport Interface
 * 
 * Implement this interface to integrate Raft with your own transport layer.
 * The transport handles RPC communication between Raft nodes.
 */

import type { NodeId } from '../../common/index.js';

/**
 * Raft node states
 */
export enum RaftState {
  Follower = 'Follower',
  Candidate = 'Candidate',
  Leader = 'Leader',
}

/**
 * Base types for Raft protocol
 */
export type Term = number;
export type LogIndex = number;

/**
 * Log entry containing command and term
 */
export interface LogEntry<T = any> {
  term: Term;
  index: LogIndex;
  command: T;
}

/**
 * RequestVote RPC - sent by candidates during election
 */
export interface RequestVoteRequest {
  type: 'RequestVote';
  term: Term;
  candidateId: NodeId;
  lastLogIndex: LogIndex;
  lastLogTerm: Term;
}

export interface RequestVoteResponse {
  type: 'RequestVoteResponse';
  term: Term;
  voteGranted: boolean;
}

/**
 * AppendEntries RPC - sent by leader for log replication and heartbeat
 */
export interface AppendEntriesRequest<T = any> {
  type: 'AppendEntries';
  term: Term;
  leaderId: NodeId;
  prevLogIndex: LogIndex;
  prevLogTerm: Term;
  entries: LogEntry<T>[];
  leaderCommit: LogIndex;
}

export interface AppendEntriesResponse {
  type: 'AppendEntriesResponse';
  term: Term;
  success: boolean;
  matchIndex?: LogIndex;
}

/**
 * Union of all RPC message types
 */
export type RaftRPCRequest<T = any> = RequestVoteRequest | AppendEntriesRequest<T>;
export type RaftRPCResponse = RequestVoteResponse | AppendEntriesResponse;

/**
 * Raft Transport Interface for RPC Communication
 * 
 * Implement this interface to provide your own transport layer.
 * Examples: HTTP, WebSocket, gRPC, TCP, Message Queue
 */
export interface RaftTransport<T = any> {
  /**
   * Send an RPC request to a specific node and wait for response
   * 
   * @param to - Target node identifier
   * @param message - RPC request (RequestVote or AppendEntries)
   * @returns Promise that resolves with the RPC response
   * @throws Error if communication fails
   */
  send(to: NodeId, message: RaftRPCRequest<T>): Promise<RaftRPCResponse>;

  /**
   * Broadcast an RPC request to multiple nodes
   * 
   * @param peers - Array of target node identifiers
   * @param message - RPC request to broadcast
   * @returns Promise that resolves with array of responses (one per peer)
   * 
   * Note: Failed requests should return error responses, not throw
   */
  broadcast(peers: NodeId[], message: RaftRPCRequest<T>): Promise<RaftRPCResponse[]>;
}

// Export alias for backward compatibility
export type { RaftTransport as Transport };
