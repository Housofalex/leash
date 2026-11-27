// Re-mounts on every navigation: plays a short gradient sweep between pages.
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
        <div className="page-sweep absolute inset-y-0 w-[60%] bg-gradient-to-r from-transparent via-purple/25 to-transparent blur-2xl" />
      </div>
      {children}
    </>
  );
}
