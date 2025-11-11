/**
 * Example API Classes demonstrating @Distributed and @RaftDistributed decorators
 */

import { Distributed, RaftDistributed, Local } from './functionStateStore.js';

// Simulated database
const db = {
  users: new Map<string, any>(),
  orders: new Map<string, any>(),
  inventory: new Map<string, number>(),
  payments: new Map<string, any>(),
};

// Initialize some inventory
db.inventory.set('item-1', 100);
db.inventory.set('item-2', 50);
db.inventory.set('item-3', 75);

/**
 * User API - Demonstrates CRDT-based eventual consistency
 */
export class UserAPI {
  @Distributed()
  async createUser(name: string, email: string) {
    const userId = `user-${Date.now()}`;
    const user = { id: userId, name, email, createdAt: Date.now() };
    db.users.set(userId, user);
    return user;
  }

  @Distributed()
  async updateUser(userId: string, updates: { name?: string; email?: string }) {
    const user = db.users.get(userId);
    if (!user) {
      throw new Error(`User ${userId} not found`);
    }
    Object.assign(user, updates);
    return user;
  }

  @Distributed()
  async getUser(userId: string) {
    const user = db.users.get(userId);
    if (!user) {
      throw new Error(`User ${userId} not found`);
    }
    return user;
  }
}

/**
 * Inventory API - Demonstrates Raft-based strong consistency
 */
export class InventoryAPI {
  @RaftDistributed({ timeout: 5000 })
  async reserveItems(items: Array<{ id: string; quantity: number }>) {
    const reserved: Array<{ id: string; quantity: number }> = [];
    let total = 0;

    for (const item of items) {
      const available = db.inventory.get(item.id) || 0;
      if (available < item.quantity) {
        throw new Error(`Insufficient inventory for ${item.id}`);
      }
      
      // Reserve inventory
      db.inventory.set(item.id, available - item.quantity);
      reserved.push(item);
      total += item.quantity * 10; // $10 per item
    }

    return { reserved, total };
  }

  @RaftDistributed()
  async releaseItems(items: Array<{ id: string; quantity: number }>) {
    for (const item of items) {
      const current = db.inventory.get(item.id) || 0;
      db.inventory.set(item.id, current + item.quantity);
    }
  }

  @Distributed()
  async getInventory(itemId: string): Promise<number> {
    return db.inventory.get(itemId) || 0;
  }
}

/**
 * Payment API - Demonstrates Raft-based strong consistency for financial operations
 */
export class PaymentAPI {
  @RaftDistributed({ timeout: 10000 })
  async processPayment(userId: string, amount: number) {
    const paymentId = `payment-${Date.now()}`;
    
    // Simulate payment processing
    const payment = {
      id: paymentId,
      userId,
      amount,
      status: 'completed',
      timestamp: Date.now(),
    };
    
    db.payments.set(paymentId, payment);
    return payment;
  }

  @RaftDistributed()
  async refundPayment(paymentId: string) {
    const payment = db.payments.get(paymentId);
    if (!payment) {
      throw new Error(`Payment ${paymentId} not found`);
    }
    payment.status = 'refunded';
    return payment;
  }
}

/**
 * Order API - Demonstrates nested distributed calls
 * This shows how a Raft-distributed function can call other distributed functions
 */
export class OrderAPI {
  constructor(
    private userAPI: UserAPI,
    private inventoryAPI: InventoryAPI,
    private paymentAPI: PaymentAPI
  ) {}

  /**
   * Place an order - top-level Raft consensus, nested calls execute locally
   */
  @RaftDistributed({ timeout: 15000 })
  async placeOrder(userId: string, items: Array<{ id: string; quantity: number }>) {
    // Validate user exists (nested CRDT call - executes locally)
    const user = await this.userAPI.getUser(userId);
    
    // Reserve inventory (nested Raft call - executes locally)
    const reservation = await this.inventoryAPI.reserveItems(items);
    
    // Process payment (nested Raft call - executes locally)
    const payment = await this.paymentAPI.processPayment(userId, reservation.total);
    
    // Create order
    const orderId = `order-${Date.now()}`;
    const order = {
      id: orderId,
      userId,
      items,
      paymentId: payment.id,
      total: reservation.total,
      status: 'completed',
      createdAt: Date.now(),
    };
    
    db.orders.set(orderId, order);
    return order;
  }

  /**
   * Cancel an order - demonstrates error handling and compensation
   */
  @RaftDistributed({ timeout: 10000 })
  async cancelOrder(orderId: string) {
    const order = db.orders.get(orderId);
    if (!order) {
      throw new Error(`Order ${orderId} not found`);
    }

    // Release inventory (nested Raft call)
    await this.inventoryAPI.releaseItems(order.items);
    
    // Refund payment (nested Raft call)
    await this.paymentAPI.refundPayment(order.paymentId);
    
    // Update order status
    order.status = 'cancelled';
    return order;
  }

  @Distributed()
  async getOrder(orderId: string) {
    const order = db.orders.get(orderId);
    if (!order) {
      throw new Error(`Order ${orderId} not found`);
    }
    return order;
  }
}

/**
 * Analytics API - Demonstrates mixing CRDT with Raft calls
 */
export class AnalyticsAPI {
  @Distributed({ broadcast: true })
  async trackEvent(eventType: string, data: any) {
    // This uses CRDT even when called from Raft context
    // Eventual consistency is fine for analytics
    return {
      eventType,
      data,
      timestamp: Date.now(),
    };
  }
}
