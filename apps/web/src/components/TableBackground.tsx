export function TableBackground() {
  return (
    <picture
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 block h-full w-full overflow-hidden"
    >
      <source
        media="(orientation: portrait)"
        type="image/webp"
        srcSet="/art/bg-table-portrait-640.webp 640w, /art/bg-table-portrait-1080.webp 1080w"
        sizes="100vw"
      />
      <source
        media="(orientation: landscape)"
        type="image/webp"
        srcSet="/art/bg-table-landscape-960.webp 960w, /art/bg-table-landscape-1920.webp 1920w"
        sizes="100vw"
      />
      <img
        src="/art/bg-table-landscape-1920.webp"
        alt=""
        className="h-full w-full object-cover opacity-90"
      />
    </picture>
  );
}
