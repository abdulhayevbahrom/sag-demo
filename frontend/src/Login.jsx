import { FormInput } from './form-controls.jsx';
import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Eye, EyeOff } from 'lucide-react';
import { useLoginMutation } from './api';
import { setSession } from './auth';
import { Button, Feedback } from './ui';
import tizimplusLogo from './assets/tizimplus.svg';
import './login.css';

export default function Login({ onRegister }) {
  const dispatch = useDispatch();
  const [login, { isLoading, error, reset }] = useLoginMutation();
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (isLoading) return;
    const values = new FormData(event.currentTarget);
    try {
      const session = await login({
        username: values.get('username').trim(),
        password: values.get('password'),
      }).unwrap();
      dispatch(setSession(session));
    } catch {
      // Feedback below displays the login error.
    }
  }

  return (
    <main className="store-login">
      <section className="store-login__card" aria-labelledby="login-heading">
        <div className="store-login__brands">
          <img className="store-login__platform" src={tizimplusLogo} width="420" height="126" alt="TizimPlus" />
        </div>
        <h1 id="login-heading" className="store-login__intro">Gilam do‘koni boshqaruv tizimiga kiring</h1>

        <form className="store-login__form" onSubmit={submit} onChange={() => error && reset()}>
          <div className="store-login__field">
            <label htmlFor="sag-username">Login</label>
            <div className="store-login__input">
              <FormInput id="sag-username" name="username" autoComplete="username"
                autoCapitalize="none" spellCheck={false} placeholder="Loginni kiriting" required />
            </div>
          </div>

          <div className="store-login__field">
            <label htmlFor="sag-password">Parol</label>
            <div className="store-login__input">
              <FormInput id="sag-password" name="password" type={showPassword ? 'text' : 'password'}
                autoComplete="current-password" placeholder="Parolni kiriting" required />
              <button type="button" className="store-login__toggle"
                aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
                onClick={() => setShowPassword(value => !value)}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <Feedback error={error} />
          <Button type="submit" className="store-login__submit" disabled={isLoading}>
            {isLoading ? 'Kirilmoqda…' : 'Kirish'}
          </Button>
          {onRegister && <p className="store-login__switch">Do‘koningiz yo‘qmi? <button type="button" onClick={onRegister}>Bepul ro‘yxatdan o‘tish</button></p>}
        </form>
      </section>
    </main>
  );
}
