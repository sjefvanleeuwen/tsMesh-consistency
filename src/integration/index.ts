/**
 * Integration Layer - Transport Interfaces
 * 
 * These interfaces allow you to integrate tsMesh-consistency
 * with your own transport implementations.
 * 
 * Import from here when implementing custom transports:
 * import { RaftTransport, CRDTTransport } from 'tsmesh-consistency/integration'
 */

// Re-export transport interfaces and related types
export type {
  RaftTransport,
  RaftRPCRequest,
  RaftRPCResponse,
  RequestVoteRequest,
  RequestVoteResponse,
  AppendEntriesRequest,
  AppendEntriesResponse,
  LogEntry,
  Term,
  LogIndex,
} from './transport/raftTransport.js';

export type {
  CRDTTransport,
  CRDTMessage,
  CounterUpdateMessage,
  RegisterUpdateMessage,
  SetUpdateMessage,
} from './transport/crdtTransport.js';

export type { NodeId } from '../common/index.js';
