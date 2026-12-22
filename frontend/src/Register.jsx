import { FormInput } from './form-controls.jsx';
import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Eye, EyeOff } from 'lucide-react';
import { useRegisterMutation } from './api';
import { setSession } from './auth';
import { Button, Feedback } from './ui';
import tizimplusLogo from './assets/tizimplus.svg';
import './login.css';

export default function Register({ onLogin }) {
  const dispatch = useDispatch();
  const [register, { isLoading, error, reset }] = useRegisterMutation();
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (isLoading) return;
    const values = new FormData(event.currentTarget);
    try {
      const session = await register({
        shopName: values.get('shopName').trim(),
        phone: values.get('phone').trim(),
        name: values.get('name').trim(),
        username: values.get('username').trim(),
        password: values.get('password'),
      }).unwrap();
      dispatch(setSession(session));
    } catch {
      // Feedback below displays the registration error.
    }
  }

  return (
    <main className="store-login">
      <section className="store-login__card" aria-labelledby="register-heading">
        <div className="store-login__brands">
          <img className="store-login__platform" src={tizimplusLogo} width="420" height="126" alt="TizimPlus" />
        </div>
        <h1 id="register-heading" className="store-login__intro">Do‘koningizni ro‘yxatdan o‘tkazing va tizimni bepul sinab ko‘ring</h1>

        <form className="store-login__form" onSubmit={submit} onChange={() => error && reset()}>
          <div className="store-login__field">
            <label htmlFor="reg-shop">Do‘kon nomi</label>
            <div className="store-login__input">
              <FormInput id="reg-shop" name="shopName" placeholder="Masalan, Baraka gilam" maxLength={80} required />
            </div>
          </div>
          <div className="store-login__field">
            <label htmlFor="reg-phone">Telefon raqami</label>
            <div className="store-login__input">
              <FormInput id="reg-phone" name="phone" type="tel" autoComplete="tel" placeholder="+998 90 123 45 67" maxLength={30} />
            </div>
          </div>
          <div className="store-login__field">
            <label htmlFor="reg-name">Ismingiz</label>
            <div className="store-login__input">
              <FormInput id="reg-name" name="name" autoComplete="name" placeholder="Ism familiya" maxLength={100} required />
            </div>
          </div>
          <div className="store-login__field">
            <label htmlFor="sag-username">Login</label>
            <div className="store-login__input">
              <FormInput id="sag-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
                placeholder="Lotin harflari, raqamlar (kamida 3 belgi)" pattern="[A-Za-z0-9_.\-]{3,40}" required />
            </div>
          </div>
          <div className="store-login__field">
            <label htmlFor="sag-password">Parol</label>
            <div className="store-login__input">
              <FormInput id="sag-password" name="password" type={showPassword ? 'text' : 'password'}
                autoComplete="new-password" placeholder="Kamida 8 belgi" minLength={8} required />
              <button type="button" className="store-login__toggle"
                aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
                onClick={() => setShowPassword(value => !value)}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <Feedback error={error} />
          <Button type="submit" className="store-login__submit" disabled={isLoading}>
            {isLoading ? 'Yaratilmoqda…' : 'Ro‘yxatdan o‘tish'}
          </Button>
          <p className="store-login__switch">Hisobingiz bormi? <button type="button" onClick={onLogin}>Kirish</button></p>
        </form>
      </section>
    </main>
  );
}
