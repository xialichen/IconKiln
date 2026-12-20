import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

// 项目地址只改片段时，和打开完整网址一样重新读取已保存的项目。
window.addEventListener('hashchange', () => location.reload())

createRoot(document.getElementById('root')!).render(<App />)
