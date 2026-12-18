// Generic placeholder screen used until a module's real screen exists.
import type { Screen } from '../../app';
import { app } from '../../app';
import { h } from '../dom';

export function makePlaceholder(title: string) {
  return class implements Screen {
    mount(root: HTMLElement) {
      root.appendChild(
        h('div.panel', { style: 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:32px;text-align:center' },
          h('div.t-title', title), h('p.t-muted', 'Coming online…'),
          h('button.btn', { onclick: () => app.go('menu') }, 'Back')),
      );
    }
    unmount() {}
  };
}
