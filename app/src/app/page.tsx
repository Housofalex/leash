import Header from "@/components/Header";
import Dashboard from "@/components/Dashboard";

// The only page of the app: the header with the wallet button, then the dashboard.
export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6 sm:py-10">
      <Header />
      <Dashboard />
    </main>
  );
}
