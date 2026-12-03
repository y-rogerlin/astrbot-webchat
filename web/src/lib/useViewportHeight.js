import { useEffect } from 'react';

const KEYBOARD_THRESHOLD = 120;

/**
 * 把浏览器的可视区域（visualViewport）同步到 CSS 变量，解决移动端键盘遮挡输入框：
 *
 * - `--app-height`：可视区域高度，聊天壳用它代替 100dvh，键盘弹起时整壳收缩
 * - `--app-top`：可视区域在布局视口中的偏移（iOS 聚焦输入框时页面会被顶起）
 * - `html.kb-open`：键盘弹出时置位，用于清掉底部安全区留白
 *
 * 每次变化后派发 `app:viewport` 事件，消息列表据此在贴底时继续贴底。
 * 不支持 visualViewport 的老 WebView（Chromium < 61）自动退回 100dvh + adjustResize。
 */
export default function useViewportHeight() {
  useEffect(() => {
    const root = document.documentElement;
    const viewport = window.visualViewport;
    let frame = 0;
    let baseline = viewport ? viewport.height : window.innerHeight;

    const apply = () => {
      frame = 0;
      const height = viewport ? viewport.height : window.innerHeight;
      const top = viewport ? viewport.offsetTop : 0;
      root.style.setProperty('--app-height', Math.round(height) + 'px');
      root.style.setProperty('--app-top', Math.round(top) + 'px');
      if (height > baseline) baseline = height;
      root.classList.toggle('kb-open', height < baseline - KEYBOARD_THRESHOLD);
      window.dispatchEvent(new Event('app:viewport'));
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(apply);
    };

    apply();
    if (viewport) {
      viewport.addEventListener('resize', schedule);
      viewport.addEventListener('scroll', schedule);
    }
    window.addEventListener('resize', schedule);

    const onOrientation = () => {
      baseline = 0;
      schedule();
    };
    window.addEventListener('orientationchange', onOrientation);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      if (viewport) {
        viewport.removeEventListener('resize', schedule);
        viewport.removeEventListener('scroll', schedule);
      }
      window.removeEventListener('resize', schedule);
      window.removeEventListener('orientationchange', onOrientation);
    };
  }, []);
}
