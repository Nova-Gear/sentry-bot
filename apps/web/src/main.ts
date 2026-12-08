import { mount } from 'svelte';

import App from './App.svelte';
import './app.css';

const target = document.getElementById('app');

if (target === null) {
  throw new Error('Elemen #app tidak ditemukan di index.html');
}

// Tema dikelola ModeWatcher (lihat App.svelte): default gelap, bisa diubah
// user ke terang lewat pengaturan dan tersimpan di localStorage.
mount(App, { target });
