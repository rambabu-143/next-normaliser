import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppProvider } from "@/contexts/AppContext";
import ClientLayout from "@/components/ClientLayout";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "AI Lead Normalizer",
  description: "Transform messy vendor data into ContactPlus-ready rows with AI",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className={inter.className}>
        <AppProvider>
          <div className="min-h-screen bg-linear-to-br from-blue-50 via-white to-indigo-50 dark:from-[#0f0f0f] dark:via-[#141414] dark:to-black">
            <ClientLayout>
              {children}
            </ClientLayout>
          </div>
        </AppProvider>
      </body>
    </html>
  );
}