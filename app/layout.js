import "./globals.css";
import Provider from "./provider";
import { Toaster } from "@/components/ui/sonner";
import { publicDemo } from "@/lib/offline";

export const metadata = {
  title: "AI Voice Recruiter",
  description: "Plan interviews from a job description, run voice interviews, and review evidence-backed reports.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="antialiased">
        {publicDemo && (
          <p className="fixed inset-x-0 bottom-0 z-50 border-t bg-blue-50 p-2 text-center text-sm">
            Demo with sample data. Questions and the voice call are simulated, and nothing is sent to an AI provider.
          </p>
        )}
        <Provider>
          {children}
            <Toaster/>
        </Provider>
      </body>
    </html>
  );
}
