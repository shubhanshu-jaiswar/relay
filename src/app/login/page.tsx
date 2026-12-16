import { Suspense } from "react";
import { LoginForm } from "@/components/LoginForm";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[var(--background)] px-4 py-12">
      <Suspense
        fallback={
          <div className="h-72 w-full max-w-md skeleton" />
        }
      >
        <LoginForm />
      </Suspense>
    </div>
  );
}
