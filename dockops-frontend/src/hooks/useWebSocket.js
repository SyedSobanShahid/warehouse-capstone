import { useEffect, useRef, useCallback } from 'react';
import { connectSocket, disconnectSocket } from '../api/websocket';

export function useWebSocket(onEvent) {
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    const socket = connectSocket((evt) => cbRef.current?.(evt));
    return () => disconnectSocket();
  }, []);
}
