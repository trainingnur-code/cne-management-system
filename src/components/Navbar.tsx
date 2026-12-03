import React, { useEffect, useRef, useState } from 'react';
import { GraduationCap, KeyRound, LogIn, LogOut, UserRound, X } from 'lucide-react';
import type { SessionUser, ViewMode } from '../types';

interface NavbarProps {
  user: SessionUser | null;
  activeView?: ViewMode;
  onLogout: () => void;
  onChangePasswordClick: () => void;
  onOpenLogin?: () => void;
}

/** Compact institutional masthead: page names belong to each page's own heading.
 * On phones, the avatar opens a read-only employee profile without occupying
 * permanent workspace. Password and sign-out actions are icon-only everywhere. */
export const Navbar: React.FC<NavbarProps> = ({
  user, activeView, onLogout, onChangePasswordClick, onOpenLogin
}) => {
  const signedIn = Boolean(user?.employeeId);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const profilePanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setProfileOpen(false); }, [user?.employeeId, activeView]);
  useEffect(() => {
    if (!profileOpen) return;
    const focusFrame = window.requestAnimationFrame(() => {
      profilePanelRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close employee profile"]')?.focus();
    });
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
        profileTriggerRef.current?.focus();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      if (profilePanelRef.current?.contains(event.target as Node) ||
          profileTriggerRef.current?.contains(event.target as Node)) return;
      setProfileOpen(false);
    };
    document.addEventListener('keydown', onEscape);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      document.removeEventListener('keydown', onEscape);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [profileOpen]);

  const dismissProfile = () => setProfileOpen(false);
  const changePassword = () => { dismissProfile(); onChangePasswordClick(); };
  const signOut = () => { dismissProfile(); onLogout(); };

  return (
    <header id="cne-navbar" className="sticky top-0 z-40 w-full border-b border-slate-200/90 bg-white/95 shadow-2xs backdrop-blur-md">
      <div className="w-full px-2 sm:px-4 lg:px-5 2xl:px-6">
        <div className={`flex items-center justify-between gap-2 ${signedIn ? 'h-14 md:h-[60px]' : 'h-16'}`}>
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700 ring-1 ring-teal-100" aria-hidden="true">
              <GraduationCap className="h-5 w-5" />
            </span>
            {signedIn ? (
              <>
                <span className="truncate text-sm font-bold tracking-tight text-slate-900 md:hidden">CNE Portal</span>
                <div className="hidden min-w-0 md:block">
                  <div className="text-[13px] font-semibold leading-tight text-slate-900 lg:text-sm">
                    Clinical Nursing Education (CNE) Portal
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium leading-tight text-teal-700">
                    CNE Cell · Nursing Services · AIIMS Rishikesh
                  </div>
                </div>
              </>
            ) : (
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-900 sm:text-base">Clinical Nursing Education (CNE) Portal</div>
                <div className="hidden text-xs text-slate-500 sm:block">CNE Cell · Nursing Services · AIIMS Rishikesh</div>
              </div>
            )}
          </div>

          <div className="relative flex shrink-0 items-center gap-1 sm:gap-2">
            {signedIn && user ? (
              <>
                {/* Employee profile is in the desktop sidebar footer; on mobile it opens here. */}
                <div className="md:hidden">
                  <button id="btn-nav-profile" ref={profileTriggerRef} type="button"
                    onClick={() => setProfileOpen(value => !value)}
                    aria-label="Employee profile" title="Employee profile" aria-haspopup="dialog"
                    aria-controls="cne-mobile-profile" aria-expanded={profileOpen}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-purple-50 text-purple-800 ring-1 ring-purple-200 hover:bg-purple-100 focus-visible:outline-2 focus-visible:outline-teal-700">
                    <span className="text-xs font-bold" aria-hidden="true">{user.name?.trim().slice(0,1).toUpperCase() || <UserRound className="h-4 w-4" />}</span>
                  </button>
                  {profileOpen && (
                    <div id="cne-mobile-profile" ref={profilePanelRef} role="dialog" aria-label="Employee profile"
                      className="absolute right-0 top-[calc(100%+12px)] z-[70] w-[min(300px,calc(100vw-16px))] rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xl">
                      <div className="flex items-start gap-3">
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-purple-100 text-sm font-bold text-purple-800" aria-hidden="true">
                          {user.name?.trim().slice(0,1).toUpperCase() || 'U'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="break-words text-sm font-bold text-slate-900">{user.name || 'Employee'}</div>
                          <div className="mt-0.5 break-words text-xs text-slate-600">{user.designation || 'Staff'} · {user.role}</div>
                        </div>
                        <button type="button" onClick={() => { setProfileOpen(false); profileTriggerRef.current?.focus(); }}
                          aria-label="Close employee profile" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100">
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <dl className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs">
                        <div className="flex justify-between gap-3"><dt className="text-slate-500">Employee ID</dt><dd className="break-all text-right font-semibold text-slate-800">{user.employeeId}</dd></div>
                        {user.assignedArea && <div className="flex justify-between gap-3"><dt className="text-slate-500">Ward / Area</dt><dd className="break-words text-right font-semibold text-slate-800">{user.assignedArea}</dd></div>}
                      </dl>
                    </div>
                  )}
                </div>
                <button id="btn-nav-change-password" type="button" onClick={changePassword}
                  title="Change Password" aria-label="Change Password"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-teal-700">
                  <KeyRound className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
                <button id="btn-nav-logout" type="button" onClick={signOut}
                  title="Sign Out" aria-label="Sign Out"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-rose-700">
                  <LogOut className="h-[18px] w-[18px]" aria-hidden="true" />
                </button>
              </>
            ) : (
              <button id="btn-nav-login" type="button" onClick={onOpenLogin}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-teal-700 px-4 text-xs font-bold text-white hover:bg-teal-800">
                <LogIn className="h-4 w-4" aria-hidden="true" /> Sign in
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
