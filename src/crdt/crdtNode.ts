/**
 * CRDT Node - Manages CRDTs and Gossip Protocol
 * 
 * Coordinates multiple CRDT instances (counters, registers, sets)
 * and propagates updates via periodic gossip protocol.
 * Uses simpler message-based transport for gossip pattern.
 */

import type { NodeId } from '../common/index.js';
import type { CRDTTransport } from '../integration/transport/crdtTransport.js';
import { GCounter } from './gCounter.js';
import { LWWRegister } from './lwwRegister.js';
import { ORSet } from './orSet.js';

export class CRDTNode {
  private nodeId: NodeId;
  private peers: NodeId[];
  private transport: CRDTTransport;
  private counters: Map<string, GCounter> = new Map();
  private registers: Map<string, LWWRegister<any>> = new Map();
  private sets: Map<string, ORSet<any>> = new Map();
  private gossipInterval: NodeJS.Timeout | null = null;

  constructor(nodeId: NodeId, peers: NodeId[], transport: CRDTTransport) {
    this.nodeId = nodeId;
    this.peers = peers;
    this.transport = transport;
    
    // Register message handler
    this.transport.registerHandler(nodeId, (msg: any) => this.handleMessage(msg));
  }

  start(gossipIntervalMs: number = 1000): void {
    // Periodic gossip to spread updates
    this.gossipInterval = setInterval(() => {
      this.gossip();
    }, gossipIntervalMs);
  }

  stop(): void {
    if (this.gossipInterval) {
      clearInterval(this.gossipInterval);
      this.gossipInterval = null;
    }
  }

  // Counter operations
  incrementCounter(name: string, amount: number = 1): void {
    if (!this.counters.has(name)) {
      this.counters.set(name, new GCounter());
    }
    this.counters.get(name)!.increment(this.nodeId, amount);
    
    // Immediately gossip the update
    this.gossipCounter(name);
  }

  getCounter(name: string): number {
    const counter = this.counters.get(name);
    return counter ? counter.getValue() : 0;
  }

  // Register operations
  setRegister(name: string, value: any): void {
    if (!this.registers.has(name)) {
      this.registers.set(name, new LWWRegister());
    }
    this.registers.get(name)!.set(value, this.nodeId);
    
    // Immediately gossip the update
    this.gossipRegister(name);
  }

  getRegister(name: string): any {
    const register = this.registers.get(name);
    return register ? register.get() : null;
  }

  // Set operations
  addToSet(name: string, value: any): void {
    if (!this.sets.has(name)) {
      this.sets.set(name, new ORSet());
    }
    this.sets.get(name)!.add(value);
    
    // Immediately gossip the update
    this.gossipSet(name);
  }

  removeFromSet(name: string, value: any): void {
    if (!this.sets.has(name)) {
      return;
    }
    this.sets.get(name)!.remove(value);
    
    // Immediately gossip the update
    this.gossipSet(name);
  }

  getSet(name: string): any[] {
    const set = this.sets.get(name);
    return set ? set.values() : [];
  }

  private gossip(): void {
    // Gossip all CRDTs to all peers
    for (const [name] of this.counters.entries()) {
      this.gossipCounter(name);
    }
    for (const [name] of this.registers.entries()) {
      this.gossipRegister(name);
    }
    for (const [name] of this.sets.entries()) {
      this.gossipSet(name);
    }
  }

  private gossipCounter(name: string): void {
    const counter = this.counters.get(name);
    if (!counter) return;

    this.transport.broadcast(this.peers, {
      type: 'counter-update',
      from: this.nodeId,
      name,
      state: Array.from(counter.getState().entries()),
    });
  }

  private gossipRegister(name: string): void {
    const register = this.registers.get(name);
    if (!register) return;

    this.transport.broadcast(this.peers, {
      type: 'register-update',
      from: this.nodeId,
      name,
      state: register.getState(),
    });
  }

  private gossipSet(name: string): void {
    const set = this.sets.get(name);
    if (!set) return;

    this.transport.broadcast(this.peers, {
      type: 'set-update',
      from: this.nodeId,
      name,
      state: set.getState(),
    });
  }

  private handleMessage(msg: any): void {
    switch (msg.type) {
      case 'counter-update':
        this.handleCounterUpdate(msg);
        break;
      case 'register-update':
        this.handleRegisterUpdate(msg);
        break;
      case 'set-update':
        this.handleSetUpdate(msg);
        break;
    }
  }

  private handleCounterUpdate(msg: any): void {
    if (!this.counters.has(msg.name)) {
      this.counters.set(msg.name, new GCounter());
    }
    
    const remoteCounter = new GCounter();
    for (const [nodeId, count] of msg.state) {
      remoteCounter.increment(nodeId, count);
    }
    
    this.counters.get(msg.name)!.merge(remoteCounter);
  }

  private handleRegisterUpdate(msg: any): void {
    if (!this.registers.has(msg.name)) {
      this.registers.set(msg.name, new LWWRegister());
    }
    
    const remoteRegister = new LWWRegister();
    remoteRegister.set(msg.state.value, msg.state.nodeId, msg.state.timestamp);
    
    this.registers.get(msg.name)!.merge(remoteRegister);
  }

  private handleSetUpdate(msg: any): void {
    if (!this.sets.has(msg.name)) {
      this.sets.set(msg.name, new ORSet());
    }
    
    const remoteSet = new ORSet();
    // Reconstruct remote set state
    for (const [value, tags] of msg.state.elements) {
      for (const tag of tags) {
        remoteSet.add(value, tag);
      }
    }
    for (const tag of msg.state.removed) {
      (remoteSet as any).removed.add(tag);
    }
    
    this.sets.get(msg.name)!.merge(remoteSet);
  }

  // Debug helpers
  getNodeId(): NodeId {
    return this.nodeId;
  }

  getAllState() {
    return {
      nodeId: this.nodeId,
      counters: Array.from(this.counters.entries()).map(([name, counter]) => 
        [name, counter.getValue()]
      ),
      registers: Array.from(this.registers.entries()).map(([name, register]) => 
        [name, register.get()]
      ),
      sets: Array.from(this.sets.entries()).map(([name, set]) => 
        [name, set.values()]
      ),
    };
  }
}
