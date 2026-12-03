import type { Metadata } from "next";
import { NotificationsFullView } from "@/components/requester/NotificationsFullView";
import { requirePageRole } from "@/lib/auth/rbac";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Notifications | Administration — RegistrarDocs AI",
  description:
    "View system and operational notifications for your RegistrarDocs AI Administrator workspace.",
};

export default async function AdminNotificationsPage() {
  await requirePageRole("admin");

  return (
    <NotificationsFullView
      apiEndpoint="/api/admin/notifications"
      requestsHref="/dashboard/admin/reports"
      showRequestDocumentCta={false}
    />
  );
}
