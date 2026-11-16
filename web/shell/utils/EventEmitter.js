/**
 * Simple EventEmitter implementation for the shell
 */

export class EventEmitter {
  constructor() {
    this.events = new Map();
  }

  on(event, handler) {
    if (!this.events.has(event)) {
      this.events.set(event, new Set());
    }
    this.events.get(event).add(handler);
    
    // Return unsubscribe function
    return () => this.off(event, handler);
  }

  off(event, handler) {
    if (this.events.has(event)) {
      this.events.get(event).delete(handler);
    }
  }

  once(event, handler) {
    const onceHandler = (...args) => {
      this.off(event, handler);
      handler(...args);
    };
    this.on(event, onceHandler);
  }

  emit(event, ...args) {
    if (this.events.has(event)) {
      this.events.get(event).forEach(handler => {
        try {
          handler(...args);
        } catch (error) {
          console.error(`Event handler error for ${event}:`, error);
        }
      });
    }
  }

  emitAsync(event, ...args) {
    if (this.events.has(event)) {
      return Promise.all(
        Array.from(this.events.get(event)).map(handler => {
          try {
            const result = handler(...args);
            return result instanceof Promise ? result : Promise.resolve(result);
          } catch (error) {
            console.error(`Event handler error for ${event}:`, error);
            return Promise.resolve();
          }
        })
      );
    }
    return Promise.resolve();
  }

  removeAllListeners(event) {
    if (event) {
      this.events.delete(event);
    } else {
      this.events.clear();
    }
  }

  listenerCount(event) {
    return this.events.has(event) ? this.events.get(event).size : 0;
  }

  rawListeners(event) {
    return this.events.has(event) ? Array.from(this.events.get(event)) : [];
  }
}

export default EventEmitter;