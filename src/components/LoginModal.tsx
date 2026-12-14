import React, { useState, useRef } from 'react';
import { GraduationCap, Lock, User, AlertCircle, ArrowRight, MailCheck, X, Eye, EyeOff, Loader2 } from 'lucide-react';
import { ApiService } from '../services/api';
import { SessionUser } from '../types';
import { useToast } from './Toast';
import { useAccessibleDialog } from './common/useAccessibleDialog';

interface LoginModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  onLoginSuccess: (user: SessionUser) => void;
  onOpenForgotPassword: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen = true,
  onClose,
  onLoginSuccess,
  onOpenForgotPassword,
}) => {
  const [employeeId, setEmployeeId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState('');

  const { error } = useToast();
  const dialogRef = useAccessibleDialog({ isOpen, onRequestClose: onClose, canClose: !loading, initialFocus: '#input-employee-id' });

  if (!isOpen) return null;

  const performLogin = async (empId: string, pass: string) => {
    if (loadingRef.current || loading) return;
    loadingRef.current = true;
    setLoading(true);
    setErrorMsg('');

    try {
      const response = await ApiService.login(empId.trim(), pass.trim());
      const sessionData = response.data;
      const validRoles = ['ADMIN', 'AREA_INCHARGE', 'EMPLOYEE'];
      const hasValidSession =
        response.success === true &&
        Boolean(sessionData) &&
        typeof sessionData?.token === 'string' &&
        sessionData.token.trim().length > 0 &&
        !sessionData.token.trim().startsWith('preview-token-') &&
        !sessionData.token.trim().startsWith('mock_token_') &&
        typeof sessionData?.employeeId === 'string' &&
        sessionData.employeeId.trim().length > 0 &&
        typeof sessionData?.role === 'string' &&
        validRoles.includes(sessionData.role.trim().toUpperCase());

      if (hasValidSession && sessionData) {
        onLoginSuccess(sessionData);
      } else {
        const msg = response.message || 'Login failed. Please verify your credentials.';
        setErrorMsg(msg);
        const title = response.errorCode === 'RATE_LIMITED'
          ? 'Rate Limited'
          : response.errorCode === 'ACCOUNT_INACTIVE'
          ? 'Account Inactive'
          : response.errorCode === 'BACKEND_NOT_CONFIGURED'
          ? 'Service Not Configured'
          : response.errorCode === 'PASSWORD_NOT_SET'
          ? 'Password Setup Required'
          : 'Authentication Error';
        error(msg, title);
      }
    } catch (err: any) {
      const msg = err?.message || 'Server error occurred during login.';
      setErrorMsg(msg);
      error(msg, 'Connection Error');
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loadingRef.current || loading) return;
    if (!employeeId.trim() || !password.trim()) {
      setErrorMsg('Please enter both your Employee ID and Password.');
      return;
    }
    await performLogin(employeeId, password);
  };

  return (
    <div className="cne-auth-overlay fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 flex items-center justify-center p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="login-dialog-title" tabIndex={-1} className="cne-auth-dialog bg-white rounded-2xl max-w-md w-full p-5 sm:p-8 shadow-2xl border border-slate-200 relative my-4 sm:my-8 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
        {onClose && (
          <button
            id="btn-close-login"
            type="button"
            onClick={onClose}
            disabled={loading}
            className="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            data-cne-popup-close aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          {/* Institutional Crest / Icon */}
          <div className="flex justify-center">
            <div className="w-14 h-14 rounded-2xl bg-teal-950 flex items-center justify-center shadow-lg border border-teal-800">
              <GraduationCap className="w-8 h-8 text-teal-400" />
            </div>
          </div>

          <h1 id="login-dialog-title" className="mt-3 text-center text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
            CNE Management System
          </h1>
          <p className="mt-0.5 text-center text-xs sm:text-sm font-medium text-teal-700">
            AIIMS, Rishikesh
          </p>
          <p className="text-center text-xs text-slate-500 mt-0.5">
            Nursing Services • CNE Portal
          </p>
        </div>

        <div className="mt-6">
          <form id="form-login" onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <div
                id="login-error-alert"
                role="alert"
                className="p-3.5 bg-rose-50 border border-rose-200 rounded-lg text-rose-900 text-xs leading-relaxed"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <div className="font-medium">{errorMsg}</div>
                </div>
              </div>
            )}

            {/* Employee ID Field */}
            <div>
              <label
                htmlFor="input-employee-id"
                className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5"
              >
                Employee ID No.
              </label>
              <div className="relative rounded-lg shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  id="input-employee-id"
                  type="text"
                  required
                  value={employeeId}
                  onChange={(e) => setEmployeeId(e.target.value)}
                  placeholder="Example ID: RSNHO000001"
                  className="block w-full pl-9 pr-3 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-sm placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-700 focus:bg-white transition-all uppercase"
                />
              </div>
            </div>

            {/* Password Field */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="input-password"
                  className="block text-xs font-bold uppercase tracking-wider text-slate-700"
                >
                  Password
                </label>
                <button
                  id="btn-forgot-password-link"
                  type="button"
                  onClick={onOpenForgotPassword}
                  className="text-xs font-semibold text-teal-700 hover:text-teal-800 transition-colors"
                >
                  Create / Reset Password
                </button>
              </div>
              <div className="relative rounded-lg shadow-xs">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  id="input-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="block w-full pl-9 pr-11 py-2.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 text-sm placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-700 focus:bg-white transition-all"
                />
                <button
                  id="btn-toggle-password-visibility"
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-teal-700 transition-colors cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Password Setup / Recovery Notice */}
            <div className="rounded-lg bg-teal-50/60 p-3 border border-teal-200 text-xs text-teal-900">
              <div className="flex items-start gap-2.5">
                <MailCheck className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold text-teal-900">First time here or forgot your password?</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-teal-800">
                    Use <span className="font-semibold">Create / Reset Password</span>. A 6-digit verification code will be sent to the email registered against your Employee ID in Officers data.
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    After verification, create your personal password and use Employee ID + Password for future logins.
                  </p>
                </div>
              </div>
            </div>

            {/* Submit Button */}
            <button
              id="btn-login-submit"
              type="submit"
              disabled={loading}
              aria-busy={loading}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg shadow-sm text-sm font-semibold text-white bg-teal-800 hover:bg-teal-900 focus:outline-hidden focus:ring-2 focus:ring-offset-2 focus:ring-teal-700 transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
            >
              {loading ? (
                <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true"/><span role="status">Authenticating credentials...</span></>
              ) : (
                <>
                  <span>Log In</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};