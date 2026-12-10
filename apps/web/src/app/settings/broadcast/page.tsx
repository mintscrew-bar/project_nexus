import { redirect } from "next/navigation";

/** 예전 방송 꾸미기 주소 — 「방송」 화면의 꾸미기 탭으로 합쳤다(2026-12-10) */
export default function BroadcastSettingsPage() {
  redirect("/streaming?tab=appearance");
}
