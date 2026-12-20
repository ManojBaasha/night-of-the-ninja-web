// Display helpers for the client. Names derive from the public card ID format so
// the browser never imports the engine manifest.

export type Night = "spy" | "mystic" | "trickster" | "blindAssassin" | "shinobi";

const kinds = {
  spy: { name: "Spy", night: "spy", text: "Look at another player’s House." },
  mystic: { name: "Mystic", night: "mystic", text: "Look at another player’s House and one card they still hold." },
  "blind-assassin": { name: "Blind Assassin", night: "blindAssassin", text: "Attack a living player." },
  shinobi: { name: "Shinobi", night: "shinobi", text: "Look at a living player’s House, then choose whether to strike." },
  shapeshifter: { name: "Shapeshifter", night: "trickster", text: "Look at two Houses and secretly swap them or not." },
  "grave-digger": { name: "Grave Digger", night: "trickster", text: "Recover one of two discarded cards." },
  troublemaker: { name: "Troublemaker", night: "trickster", text: "Look at a House, then choose whether to expose it." },
  "spirit-merchant": { name: "Spirit Merchant", night: "trickster", text: "Inspect a House or token, then optionally trade tokens." },
  thief: { name: "Thief", night: "trickster", text: "Reveal your House and optionally steal from a richer player." },
  judge: { name: "Judge", night: "trickster", text: "Reveal your House and eliminate a living player." },
  "mirror-monk": { name: "Mirror Monk", night: null, text: "When attacked, the attacker dies instead." },
  martyr: { name: "Martyr", night: null, text: "When attacked, gain Honor and die." },
  mastermind: { name: "Mastermind", night: null, text: "At the reveal, your House decides the round." },
} as const satisfies Record<string, { name: string; night: Night | null; text: string }>;

type KindKey = keyof typeof kinds;

export const nightNames: Record<Night, string> = {
  spy: "Spy", mystic: "Mystic", trickster: "Trickster", blindAssassin: "Blind Assassin", shinobi: "Shinobi",
};

function parse(cardId: string) {
  const match = /^ninja-([a-z-]+?)(?:-([1-6]))?$/.exec(cardId);
  const key = match?.[1];
  if (!match || !key || !Object.hasOwn(kinds, key)) return null;
  return { kind: kinds[key as KindKey], priority: match[2] ? Number(match[2]) : null };
}

export function cardName(cardId: string) {
  const card = parse(cardId);
  if (!card) return "Unknown card";
  return card.priority === null ? card.kind.name : `${card.kind.name} ${card.priority}`;
}

export function cardText(cardId: string) {
  return parse(cardId)?.kind.text ?? "";
}

export function cardNight(cardId: string): Night | null {
  return parse(cardId)?.kind.night ?? null;
}

export function houseName(houseId: string) {
  if (houseId === "house-ronin") return "Ronin";
  const match = /^house-(crane|lotus)-([1-5])$/.exec(houseId);
  if (!match) return "Unknown House";
  return `${match[1] === "crane" ? "Crane" : "Lotus"} ${match[2]}`;
}

export function factionName(faction: "crane" | "lotus" | "ronin") {
  return faction === "crane" ? "Crane" : faction === "lotus" ? "Lotus" : "Ronin";
}
