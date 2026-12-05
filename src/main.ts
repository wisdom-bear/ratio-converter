import { createApp } from 'vue'
import App from './App.vue'
import { setupViewportHeight } from './composables/useViewport'
import './styles.css'

setupViewportHeight()

createApp(App).mount('#app')
