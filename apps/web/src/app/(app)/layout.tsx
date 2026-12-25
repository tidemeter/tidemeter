import "@/app/globals.css";
import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { getDashboard } from "@/lib/dashboard";
import { DashboardShell } from "@/components/dashboard/shell";
import { ThemeScript } from "@/components/theme-script";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "TideMeter — Web Analytics",
  description: "Simple, privacy-focused web analytics",
};

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, websites, demo } = await getDashboard();

  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body
        className={`${inter.className} min-h-screen bg-slate-50 text-gray-900 antialiased dark:bg-[#0b0b11] dark:text-gray-100`}
      >
        <DashboardShell user={user} isDemoMode={demo} websites={websites}>
          {children}
        </DashboardShell>
      </body>
    </html>
  );
}
