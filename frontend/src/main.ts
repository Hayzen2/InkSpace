import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './app/App.vue'
import { keepShiftTabWorkingAfterClick } from './app/shift-tab-after-click'
import { markStartup } from './persistence/library-startup-marks'
import './styles/app.css'

markStartup('app-start')
keepShiftTabWorkingAfterClick()
createApp(App).use(createPinia()).mount('#app')
