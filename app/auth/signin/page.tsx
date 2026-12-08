'use client';

import { signIn } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { lt } from '@/lib/i18n/client';

function SignInContent() {
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get('callbackUrl') || '/';
  const error = searchParams.get('error');

  const handleGoogleSignIn = () => {
    signIn('google', { callbackUrl });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md space-y-8 rounded-lg border border-border bg-card p-8 shadow-lg">
        {/* Logo/Title Section */}
        <div className="text-center">
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            {lt('Welcome')}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {lt('Sign in to your account to continue')}
          </p>
        </div>

        {/* Error Message */}
        {error && (
          <div className="rounded-md bg-error p-3 text-sm text-error-foreground">
            {error === 'OAuthAccountNotLinked' && (
              <>{lt('Account linking error. Please use a different sign-in method.')}</>
            )}
            {error === 'AccessDenied' && (
              <>{lt('Access denied. You may not have permission to sign in.')}</>
            )}
            {error && !['OAuthAccountNotLinked', 'AccessDenied'].includes(error) && (
              <>{lt('An error occurred during sign in. Please try again.')}</>
            )}
          </div>
        )}

        {/* Sign in Options */}
        <div className="space-y-4">
          {/* Google Sign In Button */}
          <button
            onClick={handleGoogleSignIn}
            className="flex w-full items-center justify-center gap-3 rounded-md border border-gray-300 bg-white px-4 py-3 text-sm font-medium text-gray-700 shadow-sm transition-all hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
          >
            <svg
              className="h-5 w-5"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                fill="#4285F4"
              />
              <path
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                fill="#34A853"
              />
              <path
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                fill="#FBBC05"
              />
              <path
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                fill="#EA4335"
              />
            </svg>
            <span>{lt('Sign in with Google')}</span>
          </button>
        </div>

        {/* Terms and Privacy */}
        <div className="text-center text-xs text-muted-foreground">
          {lt('By signing in, you agree to our Terms of Service and Privacy Policy. Only authorized users can access this application.')}
        </div>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={
      <div className="flex min-h-screen items-center justify-center">
        <div className="text-muted-foreground">{lt('Loading...')}</div>
      </div>
    }>
      <SignInContent />
    </Suspense>
  );
}
