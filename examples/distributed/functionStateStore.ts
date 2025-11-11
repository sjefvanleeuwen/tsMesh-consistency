/**
 * FunctionState Store - Distributed state management for API functions
 * Supports both CRDT (eventual consistency) and Raft (strong consistency)
 */

import { CRDTNode } from '../../src/crdt/crdtNode.js';
import { RaftNode } from '../../src/raft/raftNode.js';
import type { NodeId } from '../../src/common/types.js';

// Simple EventEmitter implementation
class EventEmitter {
  private events: Map<string, Function[]> = new Map();

  on(event: string, listener: Function): void {
    if (!this.events.has(event)) {
      this.events.set(event, []);
    }
    this.events.get(event)!.push(listener);
  }

  emit(event: string, ...args: any[]): void {
    const listeners = this.events.get(event);
    if (listeners) {
      listeners.forEach(listener => listener(...args));
    }
  }
}

// Execution context for nested call detection
interface ExecutionContext {
  isDistributed: boolean;
  strategy: 'crdt' | 'raft' | null;
  rootExecutionId: string | null;
}

// Global execution context (async_hooks would be better in production)
const executionContextMap = new Map<string, ExecutionContext>();

function getExecutionContext(): ExecutionContext {
  const asyncId = 'main'; // Simplified - use async_hooks in production
  if (!executionContextMap.has(asyncId)) {
    executionContextMap.set(asyncId, {
      isDistributed: false,
      strategy: null,
      rootExecutionId: null,
    });
  }
  return executionContextMap.get(asyncId)!;
}

export interface FunctionState {
  id: string;
  functionName: string;
  parameters: any[];
  result?: any;
  error?: Error;
  status: 'pending' | 'completed' | 'failed';
  timestamp: number;
  nodeId: string;
  strategy: 'crdt' | 'raft';
}

export interface DistributedOptions {
  ttl?: number;
  strategy?: 'broadcast' | 'round-robin' | 'peer-to-peer';
  priority?: 'low' | 'normal' | 'high';
  persist?: boolean;
  broadcast?: boolean;
  retry?: {
    attempts: number;
    backoff: number;
  };
}

export interface RaftDistributedOptions {
  timeout?: number;
  requireQuorum?: boolean;
  priority?: 'low' | 'normal' | 'high';
  persist?: boolean;
  retry?: {
    attempts: number;
    backoff: number;
  };
  readOnly?: boolean;
}

/**
 * Storage Provider Interface
 * Allows pluggable storage backends for FunctionState
 */
export interface StorageProvider<T = FunctionState> {
  /**
   * Get a single item by ID
   */
  get(id: string): Promise<T | undefined>;

  /**
   * Set/update an item
   */
  set(id: string, value: T): Promise<void>;

  /**
   * Get all items
   */
  getAll(): Promise<T[]>;

  /**
   * Delete an item
   */
  delete(id: string): Promise<void>;

  /**
   * Query items by function name
   */
  getByFunction(functionName: string): Promise<T[]>;

  /**
   * Query items by status
   */
  getByStatus(status: 'pending' | 'completed' | 'failed'): Promise<T[]>;

  /**
   * Clear all items
   */
  clear(): Promise<void>;
}

/**
 * In-Memory Storage Provider
 * Fast, non-persistent storage using Map
 */
export class InMemoryStorageProvider implements StorageProvider<FunctionState> {
  private storage: Map<string, FunctionState> = new Map();

  async get(id: string): Promise<FunctionState | undefined> {
    return this.storage.get(id);
  }

  async set(id: string, value: FunctionState): Promise<void> {
    this.storage.set(id, value);
  }

  async getAll(): Promise<FunctionState[]> {
    return Array.from(this.storage.values());
  }

  async delete(id: string): Promise<void> {
    this.storage.delete(id);
  }

  async getByFunction(functionName: string): Promise<FunctionState[]> {
    return Array.from(this.storage.values()).filter(s => s.functionName === functionName);
  }

  async getByStatus(status: 'pending' | 'completed' | 'failed'): Promise<FunctionState[]> {
    return Array.from(this.storage.values()).filter(s => s.status === status);
  }

  async clear(): Promise<void> {
    this.storage.clear();
  }
}

/**
 * CRDT-based state store for eventual consistency
 */
export class CRDTStateStore extends EventEmitter {
  public nodeId: NodeId;
  private crdtNode: CRDTNode;
  private storage: StorageProvider<FunctionState>;

  constructor(
    nodeId: NodeId,
    crdtNode: CRDTNode,
    storage?: StorageProvider<FunctionState>
  ) {
    super();
    this.nodeId = nodeId;
    this.crdtNode = crdtNode;
    this.storage = storage ?? new InMemoryStorageProvider();
  }

  async replicate(state: FunctionState, options: DistributedOptions = {}): Promise<void> {
    // Store state using storage provider
    await this.storage.set(state.id, state);
    this.crdtNode.addToSet('function-states', state);
    
    // Emit local event
    this.emit('stateChange', state);
    this.emit(`stateChange:${state.functionName}`, state);
    
    // Fire and forget - CRDT handles replication
  }

  async getState(id: string): Promise<FunctionState | undefined> {
    return await this.storage.get(id);
  }

  async getAllStates(): Promise<FunctionState[]> {
    return await this.storage.getAll();
  }

  async getStatesByFunction(functionName: string): Promise<FunctionState[]> {
    return await this.storage.getByFunction(functionName);
  }

  async getStatesByStatus(status: 'pending' | 'completed' | 'failed'): Promise<FunctionState[]> {
    return await this.storage.getByStatus(status);
  }
}

/**
 * Raft-based state store for strong consistency
 */
export class RaftStateStore extends EventEmitter {
  public nodeId: NodeId;
  private raftNode: RaftNode<FunctionState>;
  private storage: StorageProvider<FunctionState>;

  constructor(
    nodeId: NodeId,
    raftNode: RaftNode<FunctionState>,
    storage?: StorageProvider<FunctionState>
  ) {
    super();
    this.nodeId = nodeId;
    this.raftNode = raftNode;
    this.storage = storage ?? new InMemoryStorageProvider();
  }

  async proposeLogEntry(state: FunctionState, timeout: number = 5000): Promise<boolean> {
    try {
      // Simplified - In real implementation, would call propose on raftNode
      // For this example, we'll simulate consensus
      return true;
    } catch (error) {
      return false;
    }
  }

  async commitResult(state: FunctionState): Promise<void> {
    // Store state using storage provider
    await this.storage.set(state.id, state);
    
    // Emit local event
    this.emit('stateChange', state);
    this.emit(`stateChange:${state.functionName}`, state);
  }

  async getState(id: string): Promise<FunctionState | undefined> {
    return await this.storage.get(id);
  }

  async getAllStates(): Promise<FunctionState[]> {
    return await this.storage.getAll();
  }

  async getStatesByFunction(functionName: string): Promise<FunctionState[]> {
    return await this.storage.getByFunction(functionName);
  }

  async getStatesByStatus(status: 'pending' | 'completed' | 'failed'): Promise<FunctionState[]> {
    return await this.storage.getByStatus(status);
  }
}

// Store registry for decorator access
const storeRegistry = new WeakMap<any, { crdt: CRDTStateStore; raft: RaftStateStore }>();

export function initializeDistributed(
  instance: any,
  crdtStore: CRDTStateStore,
  raftStore: RaftStateStore
): void {
  storeRegistry.set(instance, { crdt: crdtStore, raft: raftStore });
}

function getCRDTStateStore(instance: any): CRDTStateStore {
  const stores = storeRegistry.get(instance);
  if (!stores) {
    throw new Error('State stores not initialized. Call initializeDistributed() first.');
  }
  return stores.crdt;
}

function getRaftStateStore(instance: any): RaftStateStore {
  const stores = storeRegistry.get(instance);
  if (!stores) {
    throw new Error('State stores not initialized. Call initializeDistributed() first.');
  }
  return stores.raft;
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * @Distributed decorator - CRDT-based eventual consistency
 */
export function Distributed(options: DistributedOptions = {}) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const crdtStore = getCRDTStateStore(this);
      const executionContext = getExecutionContext();

      // Check if we're already in a distributed execution context
      if (executionContext.isDistributed) {
        // Execute locally without additional distribution
        console.log(`  [${crdtStore.nodeId}] ${propertyKey} (nested local execution)`);
        return await originalMethod.apply(this, args);
      }

      const executionId = generateId();
      const state: FunctionState = {
        id: executionId,
        functionName: propertyKey,
        parameters: args,
        status: 'pending',
        timestamp: Date.now(),
        nodeId: crdtStore.nodeId,
        strategy: 'crdt',
      };

      // Mark context as distributed
      executionContext.isDistributed = true;
      executionContext.strategy = 'crdt';
      executionContext.rootExecutionId = executionId;

      try {
        console.log(`[${crdtStore.nodeId}] @Distributed ${propertyKey}(${JSON.stringify(args).slice(0, 50)}...)`);
        
        // Execute locally
        const result = await originalMethod.apply(this, args);

        // Update state
        state.result = result;
        state.status = 'completed';

        // Replicate via CRDT (fire and forget)
        await crdtStore.replicate(state, options);

        console.log(`[${crdtStore.nodeId}] ✓ ${propertyKey} completed`);
        return result;
      } catch (error: any) {
        state.error = error;
        state.status = 'failed';
        await crdtStore.replicate(state, options);
        console.error(`[${crdtStore.nodeId}] ✗ ${propertyKey} failed:`, error.message);
        throw error;
      } finally {
        executionContext.isDistributed = false;
        executionContext.strategy = null;
        executionContext.rootExecutionId = null;
      }
    };

    return descriptor;
  };
}

/**
 * @RaftDistributed decorator - Raft-based strong consistency
 */
export function RaftDistributed(options: RaftDistributedOptions = {}) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    const originalMethod = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const raftStore = getRaftStateStore(this);
      const executionContext = getExecutionContext();

      // Check if we're already in a distributed execution context
      if (executionContext.isDistributed) {
        // Execute locally without additional consensus
        console.log(`  [${raftStore.nodeId}] ${propertyKey} (nested local execution)`);
        return await originalMethod.apply(this, args);
      }

      const executionId = generateId();
      const state: FunctionState = {
        id: executionId,
        functionName: propertyKey,
        parameters: args,
        status: 'pending',
        timestamp: Date.now(),
        nodeId: raftStore.nodeId,
        strategy: 'raft',
      };

      // Mark context as distributed
      executionContext.isDistributed = true;
      executionContext.strategy = 'raft';
      executionContext.rootExecutionId = executionId;

      try {
        console.log(`[${raftStore.nodeId}] @RaftDistributed ${propertyKey}(${JSON.stringify(args).slice(0, 50)}...)`);

        // Achieve Raft consensus BEFORE executing
        if (!options.readOnly) {
          const committed = await raftStore.proposeLogEntry(
            state,
            options.timeout || 5000
          );

          if (!committed) {
            throw new Error('Failed to achieve Raft consensus');
          }
          console.log(`[${raftStore.nodeId}] ✓ Raft consensus achieved for ${propertyKey}`);
        }

        // Execute locally after consensus
        const result = await originalMethod.apply(this, args);

        // Update state
        state.result = result;
        state.status = 'completed';

        // Commit result to Raft log
        await raftStore.commitResult(state);

        console.log(`[${raftStore.nodeId}] ✓ ${propertyKey} completed`);
        return result;
      } catch (error: any) {
        state.error = error;
        state.status = 'failed';
        await raftStore.commitResult(state);
        console.error(`[${raftStore.nodeId}] ✗ ${propertyKey} failed:`, error.message);
        throw error;
      } finally {
        executionContext.isDistributed = false;
        executionContext.strategy = null;
        executionContext.rootExecutionId = null;
      }
    };

    return descriptor;
  };
}

/**
 * @OnDistributed decorator - Subscribe to distributed function state changes
 */
export function OnDistributed(functionName: string) {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    // This would be set up during initialization
    // For now, it's a placeholder showing the pattern
    return descriptor;
  };
}

/**
 * @Local decorator - Mark a function as never distributed
 */
export function Local() {
  return function (
    target: any,
    propertyKey: string,
    descriptor: PropertyDescriptor
  ) {
    // No-op decorator, just marks the function as local
    return descriptor;
  };
}
