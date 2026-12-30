import "./globals.css";
import Provider from "./provider";
import { Toaster } from "@/components/ui/sonner";
import { demoVisitor } from "@/lib/demoSession";

export const metadata = {
  title: "AI Voice Recruiter",
  description: "Plan interviews from a job description, run voice interviews, and review evidence-backed reports.",
};

export default async function RootLayout({ children }) {
  const demo = await demoVisitor();
  return (
    <html lang="en">
      <body className="antialiased">
        {demo && (
          <p className="fixed inset-x-0 bottom-0 z-50 border-t bg-blue-50 p-2 text-center text-sm">
            Demo mode. No AI provider is used, and your interviews and reports are saved only in this browser.
          </p>
        )}
        <Provider demo={demo}>
          {children}
            <Toaster/>
        </Provider>
      </body>
    </html>
  );
}
