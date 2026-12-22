import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { markStartup } from './persistence/library-startup-marks'
import './styles/app.css'

markStartup('app-start')
createApp(App).use(createPinia()).mount('#app')
