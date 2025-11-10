/**
 * Raft Consensus Implementation
 * 
 * Strong consistency using leader-based consensus
 */

export { RaftNode } from './raftNode.js';
export { RaftLog } from './raftLog.js';
export { InMemoryTransport } from './transport.js';
export { KeyValueStateMachine } from './stateMachine.js';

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

export type { RaftTransport } from '../integration/index.js';

export { RaftState } from './types.js';
