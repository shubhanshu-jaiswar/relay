import { Suspense } from "react";
import { connection } from "next/server";
import { AppShell } from "@/components/AppShell";
import { SettingsClient } from "@/components/SettingsClient";
import { getAgentActivityStatus } from "@/lib/activity";
import { getFallbackProviderStatuses } from "@/lib/ai-router";
import { getGoogleConnectionStatus } from "@/lib/settings";

async function SettingsContent() {
  await connection();
  const [googleStatus, aiProviders, initialActivityStatus] = await Promise.all([
    getGoogleConnectionStatus(),
    Promise.resolve(getFallbackProviderStatuses()),
    getAgentActivityStatus(50),
  ]);

  return (
    <SettingsClient
      initialGoogleStatus={googleStatus}
      aiProviders={aiProviders}
      initialActivityStatus={initialActivityStatus}
    />
  );
}

export default function SettingsPage() {
  return (
    <AppShell
      title="Settings"
      subtitle="Manage Google Calendar + Gmail integration and AI summarisation providers"
    >
      <Suspense
        fallback={
          <div className="space-y-4">
            <div className="h-56 skeleton" />
            <div className="h-56 skeleton" />
          </div>
        }
      >
        <SettingsContent />
      </Suspense>
    </AppShell>
  );
}
