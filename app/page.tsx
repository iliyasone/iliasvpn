import Link from "next/link";
import { Topbar } from "@/components/Topbar";
import { currentViewer, viewerCan } from "@/lib/session";

export default async function HomePage() {
  const viewer = await currentViewer();
  const show = (s: "blancvpn" | "claude" | "codex" | "antigravity" | "gemini") => !viewer || viewerCan(viewer, s);

  return (
    <div className="container">
      <Topbar />

      <div className="home-grid">
        {show("blancvpn") && (
          <Link href="/blancvpn" className="home-card home-card-blanc">
            <img src="/logos/blancvpn.png" alt="BlancVPN" />
          </Link>
        )}
        {show("claude") && (
          <Link href="/claude" className="home-card home-card-claude">
            <img src="/logos/claude.png" alt="Claude" />
          </Link>
        )}
        {show("codex") && (
          <Link href="/codex" className="home-card home-card-codex">
            <img src="/logos/codex.svg" alt="" />
            <span>Codex</span>
          </Link>
        )}
        {show("antigravity") && (
          <Link href="/antigravity" className="home-card home-card-antigravity">
            <img src="/logos/antigravity.svg" alt="" />
            <span>Antigravity</span>
          </Link>
        )}
        {show("gemini") && (
          <Link href="/gemini" className="home-card home-card-ciao">
            <img src="/logos/ciao.svg" alt="" />
            <span>Ciao</span>
          </Link>
        )}
      </div>
    </div>
  );
}
