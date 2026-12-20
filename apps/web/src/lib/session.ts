const TOKEN_KEY = 'notn_session_token';
const NAME_KEY = 'notn_player_name';

export function getOrCreateSessionToken(): string {
  let token = window.localStorage.getItem(TOKEN_KEY);
  if (!token) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(TOKEN_KEY, token);
  }
  return token;
}

export function getSavedPlayerName(): string {
  return window.localStorage.getItem(NAME_KEY) ?? '';
}

export function savePlayerName(name: string): void {
  window.localStorage.setItem(NAME_KEY, name.trim());
}

export function getRoomCodeFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room');
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/[^A-Z]/g, '');
  return clean.length === 4 ? clean : null;
}

export function getDemoScreenFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get('demo');
}

export function setRoomCodeInUrl(code: string | null): void {
  const url = new URL(window.location.href);
  if (code) {
    url.searchParams.set('room', code.toUpperCase());
    url.searchParams.delete('demo');
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

export function buildJoinLink(roomCode: string): string {
  const url = new URL(window.location.origin);
  url.searchParams.set('room', roomCode.toUpperCase());
  return url.toString();
}
