import Image from "next/image";
import { HomeRooms } from "@/components/room-entry";
import { Shell } from "@/components/shell";

export default function Home() {
  return (
    <Shell home>
      <section className="landing">
        <div className="roof-frame">
          <Image src="/art/moonlit-rooftop.webp" alt="" fill sizes="(max-width: 600px) 100vw, 512px" preload />
        </div>
        <div className="landing-copy">
          <h1>Game night<br />under the moon.</h1>
          <p>Social deduction for 4–11 friends. Play on your phone and talk on your own group call.</p>
          <HomeRooms />
        </div>
      </section>
    </Shell>
  );
}
