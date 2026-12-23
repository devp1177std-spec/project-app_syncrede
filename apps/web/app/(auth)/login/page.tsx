'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AtSign, Lock, Eye, EyeOff } from 'lucide-react';
import { loginFormSchema, LoginFormInput } from '@social/shared';
import { HeaderBrand } from '@/components/header-brand';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { PageLoader } from '@/components/ui/loader';
import { useAuth } from '@/providers/auth-provider';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    loginWithCredentials,
    loginWithGoogle,
    isOnboarded,
    isProfileSynced,
    user,
    isLoading,
  } = useAuth();
  const redirectTarget = searchParams.get('redirect') || '/';
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSocialLoading, setIsSocialLoading] = useState(false);
  const isActionPending = useRef(false);

  // If user is already authenticated on the client, redirect based on onboarding status.
  // Only force /create-profile when profile status was actually synced (not on network failure).
  useEffect(() => {
    if (!isLoading && user) {
      if (isOnboarded || !isProfileSynced) {
        router.replace(redirectTarget);
      } else {
        router.replace('/create-profile');
      }
    }
  }, [user, isLoading, isOnboarded, isProfileSynced, router, redirectTarget]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormInput>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      identifier: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginFormInput) => {
    setFormError(null);
    const res = await loginWithCredentials(data.identifier, data.password);
    if (res.success) {
      if (
        res.onboardingStatus === 'COMPLETED' ||
        res.onboardingStatus === 'SKIPPED' ||
        res.isOnboarded ||
        res.isProfileSynced === false
      ) {
        router.push(redirectTarget);
      } else {
        router.push('/create-profile');
      }
    } else {
      setFormError(res.error || 'Invalid credentials');
    }
  };

  const handleGoogleLogin = async () => {
    if (isActionPending.current || isSocialLoading || isSubmitting) return;
    isActionPending.current = true;
    setFormError(null);
    setIsSocialLoading(true);
    try {
      const res = await loginWithGoogle();
      if (res.success) {
        if (
          res.onboardingStatus === 'COMPLETED' ||
          res.onboardingStatus === 'SKIPPED' ||
          res.isOnboarded ||
          res.isProfileSynced === false
        ) {
          router.push(redirectTarget);
        } else {
          router.push('/create-profile');
        }
      } else if (res.error) {
        setFormError(res.error);
      }
    } finally {
      isActionPending.current = false;
      setIsSocialLoading(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col justify-between p-4 xs:p-6 pt-2">
      <div className="w-full space-y-6">
        {/* Header Branding */}
        <HeaderBrand />

        {/* Title & Subtitle */}
        <div className="text-center space-y-1 pt-2">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Welcome back
          </h1>
          <p className="text-xs text-slate-500">
            Log in to continue to SocialFeed
          </p>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-2">
          {formError && (
            <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-600 rounded-xl">
              {formError}
            </div>
          )}

          {/* Single Identifier Field: Email or Username */}
          <Input
            id="identifier"
            label="Email or Username"
            placeholder="Enter your email or username"
            leftIcon={<AtSign className="w-4 h-4 text-slate-400" />}
            error={errors.identifier?.message}
            {...register('identifier')}
          />

          {/* Password Field */}
          <div className="space-y-1.5">
            <Input
              id="password"
              label="Password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter your password"
              leftIcon={<Lock className="w-4 h-4 text-slate-400" />}
              rightAdornment={
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="text-slate-400 hover:text-slate-600 focus:outline-none"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              }
              error={errors.password?.message}
              {...register('password')}
            />

            {/* Forgot password link */}
            <div className="flex justify-end pr-0.5">
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 transition"
              >
                Forgot password?
              </Link>
            </div>
          </div>

          {/* Primary Submit Button */}
          <Button
            type="submit"
            isLoading={isSubmitting}
            loadingText="Logging In..."
            disabled={isSocialLoading}
            className="w-full h-12 bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white font-semibold rounded-xl text-sm transition-all shadow-md shadow-blue-500/20 mt-2"
          >
            Log In
          </Button>
        </form>

        {/* OR Divider */}
        <div className="relative my-4">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-slate-200" />
          </div>
          <div className="relative flex justify-center text-[11px] uppercase">
            <span className="bg-white px-3 text-slate-400 font-medium tracking-wider">
              OR
            </span>
          </div>
        </div>

        {/* Social Logins */}
        <div className="space-y-2.5">
          {/* Continue with Google */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={isSocialLoading || isSubmitting}
            className="w-full h-11 px-4 border border-slate-200 hover:bg-slate-50/80 active:scale-[0.99] disabled:opacity-60 rounded-xl flex items-center justify-center gap-2.5 text-xs font-semibold text-slate-700 transition-colors"
          >
            {isSocialLoading ? (
              <Spinner size="sm" tone="muted" label="Signing in with Google" />
            ) : (
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
            )}
            Continue with Google
          </button>
        </div>
      </div>

      {/* Footer */}
      <div className="py-4 text-center">
        <p className="text-xs text-slate-500">
          Don&apos;t have an account?{' '}
          <Link
            href="/signup"
            className="font-bold text-blue-600 hover:text-blue-700 transition"
          >
            Sign up
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <React.Suspense fallback={<PageLoader label="Loading..." />}>
      <LoginForm />
    </React.Suspense>
  );
}
