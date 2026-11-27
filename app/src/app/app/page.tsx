import type { Metadata } from "next";
import Header from "@/components/Header";
import Dashboard from "@/components/Dashboard";

export const metadata: Metadata = { title: "Leash dashboard" };

// The app itself: the top bar, then the owner dashboard.
export default function AppPage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-16 sm:px-6">
      <Header />
      <Dashboard />
    </main>
  );
}
