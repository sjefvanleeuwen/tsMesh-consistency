/**
 * Unit tests for Transport layer
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryTransport } from '../transport.js';
import { RequestVoteRequest, RequestVoteResponse } from '../types.js';

describe('InMemoryTransport', () => {
  let transport: InMemoryTransport;

  beforeEach(() => {
    transport = new InMemoryTransport({ networkDelay: 0, dropRate: 0 });
  });

  it('should send message to registered handler', async () => {
    const handler = async (message: any): Promise<RequestVoteResponse> => {
      return {
        type: 'RequestVoteResponse',
        term: message.term,
        voteGranted: true,
      };
    };

    transport.registerHandler('node1', handler);

    const request: RequestVoteRequest = {
      type: 'RequestVote',
      term: 1,
      candidateId: 'node0',
      lastLogIndex: 0,
      lastLogTerm: 0,
    };

    const response = await transport.send('node1', request);
    expect(response.type).toBe('RequestVoteResponse');
    expect((response as RequestVoteResponse).voteGranted).toBe(true);
  });

  it('should throw error when no handler registered', async () => {
    const request: RequestVoteRequest = {
      type: 'RequestVote',
      term: 1,
      candidateId: 'node0',
      lastLogIndex: 0,
      lastLogTerm: 0,
    };

    await expect(transport.send('nonexistent', request)).rejects.toThrow();
  });

  it('should broadcast to multiple nodes', async () => {
    const handler1 = async (): Promise<RequestVoteResponse> => ({
      type: 'RequestVoteResponse',
      term: 1,
      voteGranted: true,
    });

    const handler2 = async (): Promise<RequestVoteResponse> => ({
      type: 'RequestVoteResponse',
      term: 1,
      voteGranted: false,
    });

    transport.registerHandler('node1', handler1);
    transport.registerHandler('node2', handler2);

    const request: RequestVoteRequest = {
      type: 'RequestVote',
      term: 1,
      candidateId: 'node0',
      lastLogIndex: 0,
      lastLogTerm: 0,
    };

    const responses = await transport.broadcast(['node1', 'node2'], request);
    expect(responses.length).toBe(2);
    expect((responses[0] as RequestVoteResponse).voteGranted).toBe(true);
    expect((responses[1] as RequestVoteResponse).voteGranted).toBe(false);
  });

  it('should handle network delay', async () => {
    const delayTransport = new InMemoryTransport({ networkDelay: 50 });
    
    const handler = async (): Promise<RequestVoteResponse> => ({
      type: 'RequestVoteResponse',
      term: 1,
      voteGranted: true,
    });

    delayTransport.registerHandler('node1', handler);

    const request: RequestVoteRequest = {
      type: 'RequestVote',
      term: 1,
      candidateId: 'node0',
      lastLogIndex: 0,
      lastLogTerm: 0,
    };

    const start = Date.now();
    await delayTransport.send('node1', request);
    const elapsed = Date.now() - start;
    
    expect(elapsed).toBeGreaterThanOrEqual(45); // Allow some timing variance
  });

  it('should simulate packet drops', async () => {
    const dropTransport = new InMemoryTransport({ dropRate: 1.0 }); // 100% drop
    
    const handler = async (): Promise<RequestVoteResponse> => ({
      type: 'RequestVoteResponse',
      term: 1,
      voteGranted: true,
    });

    dropTransport.registerHandler('node1', handler);

    const request: RequestVoteRequest = {
      type: 'RequestVote',
      term: 1,
      candidateId: 'node0',
      lastLogIndex: 0,
      lastLogTerm: 0,
    };

    await expect(dropTransport.send('node1', request)).rejects.toThrow('packet dropped');
  });

  it('should handle broadcast failures gracefully', async () => {
    const handler = async (): Promise<RequestVoteResponse> => ({
      type: 'RequestVoteResponse',
      term: 1,
      voteGranted: true,
    });

    transport.registerHandler('node1', handler);
    // node2 not registered

    const request: RequestVoteRequest = {
      type: 'RequestVote',
      term: 1,
      candidateId: 'node0',
      lastLogIndex: 0,
      lastLogTerm: 0,
    };

    const responses = await transport.broadcast(['node1', 'node2'], request);
    expect(responses.length).toBe(2);
    expect((responses[0] as RequestVoteResponse).voteGranted).toBe(true);
    expect((responses[1] as RequestVoteResponse).voteGranted).toBe(false); // Error response
  });
});
