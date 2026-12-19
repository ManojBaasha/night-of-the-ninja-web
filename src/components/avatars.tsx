import type { CSSProperties } from "react";

const masks = [
  { name: "Ember", sky: "#f6c4ad", cloth: "#9c352e", face: "#ffe7bd", mark: "◆" },
  { name: "Fern", sky: "#b8dfca", cloth: "#235e57", face: "#eaf2c8", mark: "✦" },
  { name: "Dusk", sky: "#d8c8f6", cloth: "#514078", face: "#fff0f6", mark: "☾" },
  { name: "Marigold", sky: "#fae2af", cloth: "#8b501c", face: "#fff1c6", mark: "✿" },
  { name: "Rain", sky: "#bcd9f5", cloth: "#2d587d", face: "#e2f4fa", mark: "◈" },
  { name: "Moth", sky: "#f3cce2", cloth: "#874463", face: "#ffefdb", mark: "✧" },
  { name: "Reed", sky: "#dae8af", cloth: "#4d642c", face: "#f5f3cd", mark: "❧" },
  { name: "Tide", sky: "#acdedc", cloth: "#145860", face: "#e3f7f2", mark: "≈" },
  { name: "Comet", sky: "#ffcf8e", cloth: "#904221", face: "#fff0d2", mark: "✶" },
  { name: "Plum", sky: "#dfbed5", cloth: "#633c66", face: "#fde0ec", mark: "✣" },
  { name: "Frost", sky: "#d6e6ee", cloth: "#3e5c70", face: "#f3f9ff", mark: "❅" },
  { name: "Flint", sky: "#c6ccdc", cloth: "#343d5a", face: "#f3e2ce", mark: "▲" },
] as const;

function Illustration({ mask, id }: { mask: (typeof masks)[number]; id: number }) {
  const palette = { "--sky": mask.sky, "--cloth": mask.cloth, "--mask": mask.face } as CSSProperties;
  return (
    <span aria-hidden="true" className={`avatar-art avatar-art-${id}`} style={palette}>
      <span className="avatar-hood"><span className="avatar-mask"><span>{mask.mark}</span></span></span>
      <span className="avatar-collar" />
    </span>
  );
}

export function PlayerAvatar({ id }: { id: number }) {
  const mask = masks[id - 1];
  return mask ? <Illustration mask={mask} id={id} /> : null;
}

export function AvatarPicker({ value, onChange, disabled }: {
  value: number;
  onChange: (id: number) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="avatar-field" disabled={disabled}>
      <legend>Choose your avatar</legend>
      <div className="avatar-grid">
        {masks.map((mask, index) => {
          const id = index + 1;
          return (
            <label className="avatar-option" key={id}>
              <input type="radio" name="avatar" value={id} checked={value === id} onChange={() => onChange(id)} />
              <Illustration id={id} mask={mask} />
              <span>{mask.name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
