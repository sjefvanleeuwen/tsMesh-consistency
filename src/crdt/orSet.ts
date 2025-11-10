/**
 * OR-Set: Observed-Remove Set CRDT
 * 
 * A state-based CRDT that implements a set with add and remove operations.
 * Each addition is tagged with a unique identifier.
 * Add-wins semantics: concurrent add and remove, the add wins.
 * Supports operations without conflicts through observed-remove pattern.
 */

export class ORSet<T> {
  private elements: Map<T, Set<string>> = new Map(); // value -> set of unique tags
  private removed: Set<string> = new Set(); // removed tags

  add(value: T, tag: string = `${Date.now()}-${Math.random()}`): string {
    if (!this.elements.has(value)) {
      this.elements.set(value, new Set());
    }
    this.elements.get(value)!.add(tag);
    return tag;
  }

  remove(value: T): void {
    const tags = this.elements.get(value);
    if (tags) {
      for (const tag of tags) {
        this.removed.add(tag);
      }
    }
  }

  has(value: T): boolean {
    const tags = this.elements.get(value);
    if (!tags) return false;
    
    // Value exists if any tag is not removed
    for (const tag of tags) {
      if (!this.removed.has(tag)) return true;
    }
    return false;
  }

  values(): T[] {
    const result: T[] = [];
    for (const [value, tags] of this.elements.entries()) {
      for (const tag of tags) {
        if (!this.removed.has(tag)) {
          result.push(value);
          break;
        }
      }
    }
    return result;
  }

  merge(other: ORSet<T>): void {
    // Merge elements
    for (const [value, tags] of other.elements.entries()) {
      if (!this.elements.has(value)) {
        this.elements.set(value, new Set());
      }
      for (const tag of tags) {
        this.elements.get(value)!.add(tag);
      }
    }
    
    // Merge removed tags
    for (const tag of other.removed) {
      this.removed.add(tag);
    }
  }

  getState() {
    return {
      elements: Array.from(this.elements.entries()).map(([v, tags]) => 
        [v, Array.from(tags)]
      ),
      removed: Array.from(this.removed),
    };
  }
}
