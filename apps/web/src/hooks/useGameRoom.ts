import { useCallback, useEffect, useRef, useState } from 'react';
import PartySocket from 'partysocket';
import type {
  ClientMessage,
  GameAction,
  PlayerGameView,
  ServerMessage,
} from '@notn/shared';
import { getOrCreateSessionToken } from '../lib/session.js';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface UseGameRoomResult {
  view: PlayerGameView | null;
  playerId: string | null;
  status: ConnectionStatus;
  error: string | null;
  kickedReason: string | null;
  secondsLeft: number | null;
  sendAction: (action: GameAction) => void;
  clearError: () => void;
}

export function useGameRoom(
  roomCode: string | null,
  playerName: string,
): UseGameRoomResult {
  const [view, setView] = useState<PlayerGameView | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const socketRef = useRef<PartySocket | null>(null);
  const nameRef = useRef(playerName);
  nameRef.current = playerName;

  useEffect(() => {
    if (!roomCode) {
      setView(null);
      setPlayerId(null);
      setStatus('disconnected');
      setKickedReason(null);
      return;
    }

    const sessionToken = getOrCreateSessionToken();
    setStatus('connecting');
    setError(null);
    setKickedReason(null);

    const socket = new PartySocket({
      host: window.location.host,
      party: 'game-room',
      room: roomCode.toUpperCase(),
    });
    socketRef.current = socket;

    const sendHello = () => {
      const hello: ClientMessage = {
        type: 'HELLO',
        sessionToken,
        ...(nameRef.current.trim() ? { name: nameRef.current.trim() } : {}),
      };
      socket.send(JSON.stringify(hello));
    };

    socket.addEventListener('open', () => {
      setStatus('connected');
      sendHello();
    });

    socket.addEventListener('close', () => {
      setStatus('disconnected');
    });

    socket.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        if (msg.type === 'WELCOME') {
          setPlayerId(msg.playerId);
        } else if (msg.type === 'STATE') {
          setView(msg.view);
        } else if (msg.type === 'ERROR') {
          setError(msg.message);
        } else if (msg.type === 'KICKED') {
          setKickedReason(msg.reason);
          socket.close();
        }
      } catch {
        // Ignore malformed payloads
      }
    });

    return () => {
      socket.close();
      socketRef.current = null;
    };
  }, [roomCode]);

  // Countdown ticker synced to view.deadline
  useEffect(() => {
    if (!view || view.deadline === null || view.paused) {
      setSecondsLeft(null);
      return;
    }
    const deadline = view.deadline;
    const update = () => {
      setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [view?.deadline, view?.paused]);

  const sendAction = useCallback((action: GameAction) => {
    const sock = socketRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) {
      setError('Not connected to room server.');
      return;
    }
    setError(null);
    const msg: ClientMessage = { type: 'ACTION', action };
    sock.send(JSON.stringify(msg));
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return {
    view,
    playerId,
    status,
    error,
    kickedReason,
    secondsLeft,
    sendAction,
    clearError,
  };
}
