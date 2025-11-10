/**
 * Simple state machine implementation
 */

import { StateMachine } from './types.js';

export type { StateMachine };

/**
 * Key-value store state machine
 */
export class KeyValueStateMachine implements StateMachine<KVCommand> {
  private store: Map<string, any>;

  constructor() {
    this.store = new Map();
  }

  apply(command: KVCommand): any {
    switch (command.type) {
      case 'set':
        this.store.set(command.key, command.value);
        return { success: true };
      
      case 'get':
        return { value: this.store.get(command.key) };
      
      case 'delete':
        const existed = this.store.delete(command.key);
        return { success: existed };
      
      default:
        throw new Error(`Unknown command type: ${(command as any).type}`);
    }
  }

  getState(): Record<string, any> {
    return Object.fromEntries(this.store.entries());
  }

  reset(): void {
    this.store.clear();
  }
}

export type KVCommand =
  | { type: 'set'; key: string; value: any }
  | { type: 'get'; key: string }
  | { type: 'delete'; key: string };
