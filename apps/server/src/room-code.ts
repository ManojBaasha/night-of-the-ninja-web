const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // Excludes ambiguous I, L, O
const REJOIN_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // Excludes 0, 1, I, L, O

export function generateRoomCode(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_ALPHABET[bytes[i]! % ROOM_ALPHABET.length]!;
  }
  return code;
}

export function generateRejoinCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += REJOIN_ALPHABET[bytes[i]! % REJOIN_ALPHABET.length]!;
  }
  return code;
}

export function normalizeRejoinCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

export function isValidRoomCode(code: string): boolean {
  return /^[A-Z]{4}$/.test(code);
}
