import { useState } from 'react';
import { api, setToken } from '../api';
import { useI18n } from '../i18n';
import { User } from '../types';

interface Props {
  onClose: () => void;
  onDone: (user: User) => void;
}

export default function AuthModal({ onClose, onDone }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // 前端校验：昵称 trim 后 ≥2 字符、密码 ≥8 字符
  const nicknameValid = nickname.trim().length >= 2;
  const passwordValid = password.length >= 8;
  const formValid = nicknameValid && passwordValid;

  const submit = async () => {
    if (busy || !formValid) return;
    setErr('');
    setBusy(true);
    try {
      const name = nickname.trim();
      const res = mode === 'register' ? await api.register(name, password) : await api.login(name, password);
      setToken(res.token);
      onDone(res.user);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width: 420 }}>
        <div className="modal-head">
          <h2>{mode === 'register' ? t('auth.registerTitle') : t('auth.loginTitle')}</h2>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="modal-body">
            <div className="form-row">
              <label>{t('auth.nickname')}</label>
              <input className="form-input" value={nickname} minLength={2} maxLength={24} onChange={(e) => setNickname(e.target.value)} placeholder={t('auth.nicknamePh')} />
            </div>
            <div className="form-row">
              <label>{t('auth.password')}</label>
              <input className="form-input" type="password" value={password} minLength={8} onChange={(e) => setPassword(e.target.value)} placeholder="••••" />
              <div className="form-hint">{t('auth.passwordHint')}</div>
            </div>
            <div className="form-error">{err}</div>
            <div className="auth-switch">
              {mode === 'register' ? (
                <>{t('auth.hasAccount')} <a href="#" onClick={(e) => { e.preventDefault(); setMode('login'); setErr(''); }}>{t('auth.loginLink')}</a></>
              ) : (
                <>{t('auth.noAccount')} <a href="#" onClick={(e) => { e.preventDefault(); setMode('register'); setErr(''); }}>{t('auth.registerLink')}</a></>
              )}
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !formValid}>
              {busy ? t('common.submit') : mode === 'register' ? t('auth.registerBtn') : t('auth.loginBtn')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
