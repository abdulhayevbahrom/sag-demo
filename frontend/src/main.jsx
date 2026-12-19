import React from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter } from 'react-router-dom';
import { configureStore } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';
import { ConfigProvider } from 'antd';
import auth, { storeSession } from './auth';
import { api } from './api';
import './styles.css';
import App from './App';

const store = configureStore({
  reducer: { auth, [api.reducerPath]: api.reducer },
  middleware: getDefault => getDefault().concat(api.middleware),
});
setupListeners(store.dispatch);
let lastSession = store.getState().auth;
store.subscribe(() => {
  const session = store.getState().auth;
  if (session !== lastSession) {
    lastSession = session;
    storeSession(session);
  }
});

createRoot(document.getElementById('root')).render(
  <React.StrictMode><Provider store={store}><BrowserRouter><ConfigProvider theme={{ token: {
    colorPrimary: '#6B2E8A', colorText: '#261530', colorBorder: '#A99BAD',
    colorBgContainer: '#FFFFFF', fontFamily: 'Roboto, Arial, sans-serif', borderRadius: 9, controlHeight: 40,
  } }}><App /></ConfigProvider></BrowserRouter></Provider></React.StrictMode>,
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(error => {
      console.error('Ilovani o‘rnatish xizmati ishga tushmadi:', error);
    });
  });
}
