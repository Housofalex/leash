import type { Metadata } from "next";
import InvoiceSheet from "@/components/site/InvoiceSheet";

export const metadata: Metadata = { title: "Sample invoice", robots: { index: false } };

// Demo merchant address: add it to an agent's allowlist to see the invoice paid.
const DEMO_MERCHANT = "7v54NWdBtkjuAFJrLGsS2SXnuk8nKam81mZJeeYxVFi9";

export default function DemoInvoicePage() {
  return (
    <InvoiceSheet
      number="LSH-2026-0042" issuer="Northwind Hosting Ltd" date="28 November 2026" due="5 December 2026"
      lines={[{ item: "Cloud hosting, December 2026", amount: "0.04 SOL" }, { item: "Daily backups", amount: "0.01 SOL" }]}
      total="0.05 SOL" payTo={DEMO_MERCHANT}
    />
  );
}
