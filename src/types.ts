/**
 * Core Raft protocol types and interfaces
 */

export type NodeId = string;
export type Term = number;
export type LogIndex = number;

/**
 * Raft node states
 */
export enum RaftState {
  Follower = 'Follower',
  Candidate = 'Candidate',
  Leader = 'Leader',
}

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
  matchIndex?: LogIndex; // For optimization
}

/**
 * Union of all RPC message types
 */
export type RaftRPCRequest<T = any> = RequestVoteRequest | AppendEntriesRequest<T>;
export type RaftRPCResponse = RequestVoteResponse | AppendEntriesResponse;
export type RaftMessage<T = any> = RaftRPCRequest<T> | RaftRPCResponse;

/**
 * Persistent state on all servers (must survive restarts)
 */
export interface PersistentState<T = any> {
  currentTerm: Term;
  votedFor: NodeId | null;
  log: LogEntry<T>[];
}

/**
 * Volatile state on all servers
 */
export interface VolatileState {
  commitIndex: LogIndex;
  lastApplied: LogIndex;
}

/**
 * Volatile state on leaders (reinitialized after election)
 */
export interface LeaderState {
  nextIndex: Map<NodeId, LogIndex>;
  matchIndex: Map<NodeId, LogIndex>;
}

/**
 * Configuration for Raft node
 */
export interface RaftConfig {
  nodeId: NodeId;
  peers: NodeId[];
  electionTimeoutMin: number; // milliseconds
  electionTimeoutMax: number; // milliseconds
  heartbeatInterval: number; // milliseconds
}

/**
 * State machine interface - apply committed commands
 */
export interface StateMachine<T = any, R = any> {
  apply(command: T): R;
  getState(): any;
}
