/**
 * RaftClusterManager - Abstracts away Raft complexity
 * Provides simple interface for distributed consensus
 */

import { RaftNode, InMemoryTransport, KeyValueStateMachine, RaftConfig, RaftState } from '../src/index.js';

export interface ClusterConfig {
  nodeId: string;
  allNodeIds: string[];
  electionTimeoutMin?: number;
  electionTimeoutMax?: number;
  heartbeatInterval?: number;
}

export interface Command {
  type: string;
  [key: string]: any;
}

/**
 * Simple abstraction over Raft for application use
 */
export class RaftClusterManager {
  private node: RaftNode;
  private stateMachine: KeyValueStateMachine;
  private transport: InMemoryTransport;
  private nodeId: string;

  constructor(config: ClusterConfig, transport?: InMemoryTransport) {
    this.nodeId = config.nodeId;
    this.stateMachine = new KeyValueStateMachine();
    
    // Use provided transport or create new one
    this.transport = transport ?? new InMemoryTransport({ networkDelay: 5, dropRate: 0 });

    const raftConfig: RaftConfig = {
      nodeId: config.nodeId,
      peers: config.allNodeIds.filter(id => id !== config.nodeId),
      electionTimeoutMin: config.electionTimeoutMin ?? 150,
      electionTimeoutMax: config.electionTimeoutMax ?? 300,
      heartbeatInterval: config.heartbeatInterval ?? 50,
    };

    this.node = new RaftNode(raftConfig, this.transport, this.stateMachine);
    
    // Register RPC handler
    this.transport.registerHandler(config.nodeId, (msg) => this.node.handleRPC(msg));
  }

  /**
   * Start the Raft node
   */
  start(): void {
    this.node.start();
  }

  /**
   * Stop the Raft node
   */
  stop(): void {
    this.node.stop();
  }

  /**
   * Submit a command - automatically forwards to leader if needed
   */
  async submitCommand(command: Command): Promise<{ success: boolean; error?: string; leaderId?: string }> {
    const state = this.node.getState();
    
    if (state !== RaftState.Leader) {
      const leaderId = this.node.getCurrentLeader();
      return {
        success: false,
        error: 'Not the leader',
        leaderId: leaderId ?? undefined,
      };
    }

    try {
      const result = await this.node.submitCommand(command);
      return { success: result.success };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  }

  /**
   * Read from state machine (can read from any node)
   */
  read(key: string): any {
    const result = this.stateMachine.apply({ type: 'get', key });
    return result.value;
  }

  /**
   * Get all state (for debugging)
   */
  getState(): any {
    return this.stateMachine.getState();
  }

  /**
   * Check if this node is the leader
   */
  isLeader(): boolean {
    return this.node.getState() === RaftState.Leader;
  }

  /**
   * Get current leader ID
   */
  getLeaderId(): string | null {
    return this.node.getCurrentLeader();
  }

  /**
   * Get node role (Follower/Candidate/Leader)
   */
  getRole(): string {
    return this.node.getState();
  }

  /**
   * Get cluster info
   */
  getClusterInfo() {
    return {
      nodeId: this.nodeId,
      role: this.node.getState(),
      term: this.node.getCurrentTerm(),
      leaderId: this.node.getCurrentLeader(),
      commitIndex: this.node.getCommitIndex(),
    };
  }

  /**
   * Get the transport (for connecting multiple nodes in same process)
   */
  getTransport(): InMemoryTransport {
    return this.transport;
  }
}
