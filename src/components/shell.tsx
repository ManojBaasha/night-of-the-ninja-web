import Link from "next/link";
import type { ReactNode } from "react";

export function Shell({ children, home = false }: { children: ReactNode; home?: boolean }) {
  return (
    <div className="shell">
      <header className="masthead">
        <Link className="wordmark" href="/" aria-label="Moonlit Table home" prefetch={false}>
          <span className="moonmark" aria-hidden="true" />
          Moonlit Table
        </Link>
        {home ? <a className="text-link" href="/login">Sign in</a> : null}
      </header>
      <main>{children}</main>
    </div>
  );
}
