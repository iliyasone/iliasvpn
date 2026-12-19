import { headers } from "next/headers";
import { AntigravityPage } from "@/components/AntigravityPage";
import { Locked } from "@/components/Locked";
import { antigravityPlatform } from "@/lib/hub-setup";
import { currentViewer, viewerCan } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AntigravityRoute({ searchParams }: { searchParams: Promise<{ bad?: string; os?: string }> }) {
  const viewer = await currentViewer();
  const { bad, os } = await searchParams;
  if (!viewer || !viewerCan(viewer, "antigravity")) {
    return <Locked logo="/logos/antigravity.svg" alt="Antigravity" signedIn={Boolean(viewer)} bad={Boolean(bad)} />;
  }
  const platform = antigravityPlatform((await headers()).get("user-agent") ?? "", os);
  return <AntigravityPage me={viewer.me} platform={platform} />;
}
