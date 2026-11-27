import type { Metadata } from "next";
import Dashboard from "@/components/Dashboard";

export const metadata: Metadata = { title: "Dashboard" };

export default function AppPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-20 sm:px-6">
      <Dashboard />
    </main>
  );
}
