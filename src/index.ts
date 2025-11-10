/**
 * tsMesh-consistency - Distributed Consistency Implementations
 * 
 * Provides both strong consistency (Raft) and eventual consistency (CRDT) implementations.
 */

// Common types
export type { NodeId, StateMachine } from './common/index.js';

// Raft (Strong Consistency)
export {
  RaftNode,
  RaftLog,
  InMemoryTransport,
  KeyValueStateMachine,
  RaftState,
} from './raft/index.js';

export type {
  Term,
  LogIndex,
  LogEntry,
  RaftConfig,
  RequestVoteRequest,
  RequestVoteResponse,
  AppendEntriesRequest,
  AppendEntriesResponse,
  RaftRPCRequest,
  RaftRPCResponse,
  RaftMessage,
  PersistentState,
  VolatileState,
  LeaderState,
  RaftTransport,
} from './raft/index.js';

// CRDT (Eventual Consistency)
export {
  GCounter,
  LWWRegister,
  ORSet,
  CRDTNode,
  InMemoryCRDTTransport,
} from './crdt/index.js';

export type { CRDTTransport } from './crdt/index.js';
