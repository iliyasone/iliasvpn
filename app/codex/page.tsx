import { CodexPage } from "@/components/CodexPage";
import { Locked } from "@/components/Locked";
import { currentViewer, viewerCan } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function CodexRoute({ searchParams }: { searchParams: Promise<{ bad?: string }> }) {
  const viewer = await currentViewer();
  if (!viewer || !viewerCan(viewer, "codex")) {
    const { bad } = await searchParams;
    return <Locked logo="/logos/codex.svg" alt="Codex" signedIn={Boolean(viewer)} bad={Boolean(bad)} />;
  }
  return <CodexPage me={viewer.me} />;
}
