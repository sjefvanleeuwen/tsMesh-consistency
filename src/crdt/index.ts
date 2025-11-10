/**
 * CRDT (Conflict-Free Replicated Data Types) Implementation
 * 
 * Eventual consistency without coordination
 */

export { GCounter } from './gCounter.js';
export { LWWRegister } from './lwwRegister.js';
export { ORSet } from './orSet.js';
export { CRDTNode } from './crdtNode.js';
export { InMemoryCRDTTransport } from './inMemoryTransport.js';
export type { CRDTTransport } from '../integration/transport/crdtTransport.js';
