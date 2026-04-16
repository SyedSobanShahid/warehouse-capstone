import { io } from 'socket.io-client';
import { API_URL } from './client';

let socket = null;

export function connectSocket(onEvent) {
  if (socket?.connected) return socket;

  try {
    socket = io(API_URL, {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 5000,
      reconnectionAttempts: 3,
      timeout: 5000,
      autoConnect: true,
    });

    socket.on('connect', () => {
      onEvent?.({ type: 'connected' });
    });

    socket.on('disconnect', (reason) => {
      onEvent?.({ type: 'disconnected', reason });
    });

    socket.on('connect_error', () => {
      // Server doesn't support Socket.IO — fail silently
      socket?.disconnect();
      socket = null;
    });

    const events = [
      'appointment_arrived',
      'dock_door_freed',
      'task_completed',
      'recommendation_generated',
      'sla_at_risk',
    ];

    events.forEach((evt) => {
      socket?.on(evt, (data) => {
        onEvent?.({ type: evt, data });
      });
    });
  } catch {
    // Socket.IO not available — no-op
    socket = null;
  }

  return socket;
}

export function disconnectSocket() {
  try {
    socket?.disconnect();
  } catch { /* silent */ }
  socket = null;
}

export function getSocket() {
  return socket;
}
