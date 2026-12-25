class WebSocketService {
  constructor() {
    this.ws = null;
    this.listeners = {};
  }

  /**
   * Opens a connection, replacing one that is still being set up. An open one is reused.
   * onClose fires only when the connection is lost or refused, never after disconnect().
   */
  connect(url, { onOpen, onClose }) {
    if (this.isOpen()) { onOpen(); return; }
    this.disconnect();

    const ws = new WebSocket(url);
    this.ws = ws;
    const current = () => this.ws === ws;
    ws.onopen = () => { if (current()) onOpen(); };
    ws.onclose = () => { if (current()) { this.ws = null; onClose(); } };
    ws.onmessage = (event) => {
      if (!current()) return;
      let data;
      try {
        data = JSON.parse(event.data);
      } catch (err) {
        console.error('Failed to parse WebSocket message', err);
        return;
      }
      (this.listeners[data.type] || []).forEach((callback) => callback(data));
    };
  }

  isOpen() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  disconnect() {
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }

  /** Returns false if the message could not be sent. */
  send(data) {
    if (!this.isOpen()) return false;
    this.ws.send(JSON.stringify(data));
    return true;
  }

  on(eventType, callback) {
    (this.listeners[eventType] ??= []).push(callback);
    return () => { this.listeners[eventType] = this.listeners[eventType].filter((cb) => cb !== callback); };
  }
}

export const wsService = new WebSocketService();
