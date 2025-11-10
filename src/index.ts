/**
 * tsMesh-consistency - Raft Consensus Implementation
 * 
 * A complete, strongly-consistent distributed consensus implementation using the Raft algorithm.
 */

export { RaftNode } from './raft-node.js';
export { RaftLog } from './raft-log.js';
export { InMemoryTransport } from './transport.js';
export { KeyValueStateMachine } from './state-machine.js';

export type {
  NodeId,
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
  StateMachine,
} from './types.js';

export { RaftState } from './types.js';
export type { Transport } from './transport.js';
