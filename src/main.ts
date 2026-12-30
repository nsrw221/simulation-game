import { mountApp } from './ui/app.js';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app container');
if (new URLSearchParams(location.search).get('studio') === '1') {
  void import('./ui/studio.js').then(({mountStudio})=>mountStudio(root,localStorage)).catch(()=>{
    root.textContent = '试验页加载失败，请检查浏览器存储权限后刷新。';
  });
} else mountApp(root);
