import { AntigravityPage } from "@/components/AntigravityPage";
import { Locked } from "@/components/Locked";
import { currentViewer, viewerCan } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AntigravityRoute({ searchParams }: { searchParams: Promise<{ bad?: string }> }) {
  const viewer = await currentViewer();
  if (!viewer || !viewerCan(viewer, "antigravity")) {
    const { bad } = await searchParams;
    return <Locked logo="/logos/antigravity.svg" alt="Antigravity" signedIn={Boolean(viewer)} bad={Boolean(bad)} />;
  }
  return <AntigravityPage me={viewer.me} />;
}
