import { WidgetType, type EditorView } from '@codemirror/view';
import katex from 'katex';
import type { ImageResolution } from '../../markdown/images';

const TASK_MARKER_PATTERN = /^\[([ xX])\]$/u;

export class TaskCheckboxWidget extends WidgetType {
  constructor(
    private readonly from: number,
    private readonly checked: boolean,
    private readonly label: string,
  ) {
    super();
  }

  eq(other: TaskCheckboxWidget): boolean {
    return other.from === this.from && other.checked === this.checked && other.label === this.label;
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'tv-task-checkbox';
    input.checked = this.checked;
    input.contentEditable = 'false';
    if (this.label.length > 0) {
      input.setAttribute('aria-label', this.label);
    }
    input.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    input.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const current = view.state.doc.sliceString(this.from, this.from + 3);
      const match = TASK_MARKER_PATTERN.exec(current);
      if (!match) {
        return;
      }
      const mark = match[1] ?? ' ';
      view.dispatch({
        changes: {
          from: this.from,
          to: this.from + 3,
          insert: mark === ' ' ? '[x]' : '[ ]',
        },
        userEvent: 'input.toggle-task',
      });
    });
    return input;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class MathWidget extends WidgetType {
  constructor(
    private readonly source: string,
    private readonly display: boolean,
  ) {
    super();
  }

  eq(other: MathWidget): boolean {
    return other.source === this.source && other.display === this.display;
  }

  toDOM(): HTMLElement {
    const element = document.createElement(this.display ? 'div' : 'span');
    element.className = this.display ? 'tv-math-block' : 'tv-math-inline';
    element.contentEditable = 'false';
    try {
      element.innerHTML = katex.renderToString(this.source, {
        displayMode: this.display,
        throwOnError: false,
      });
    } catch {
      element.textContent = this.source;
    }
    return element;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class ImageWidget extends WidgetType {
  constructor(
    private readonly resolution: ImageResolution,
    private readonly alt: string,
    private readonly fallbackText: string,
  ) {
    super();
  }

  eq(other: ImageWidget): boolean {
    return (
      other.resolution.kind === this.resolution.kind &&
      (other.resolution.kind === 'blocked' ||
        this.resolution.kind === 'blocked' ||
        other.resolution.url === this.resolution.url) &&
      other.alt === this.alt &&
      other.fallbackText === this.fallbackText
    );
  }

  toDOM(): HTMLElement {
    const frame = document.createElement('span');
    frame.className = 'tv-image-frame';
    if (this.resolution.kind === 'blocked') {
      frame.classList.add('tv-image-blocked');
      const fallback = document.createElement('span');
      fallback.className = 'tv-image-fallback';
      fallback.textContent = this.fallbackText;
      frame.append(fallback);
      return frame;
    }

    const image = document.createElement('img');
    image.className = 'tv-image';
    image.setAttribute('src', this.resolution.url);
    image.setAttribute('alt', this.alt);
    image.setAttribute('loading', 'lazy');
    if (this.resolution.kind === 'remote') {
      image.setAttribute('referrerpolicy', 'no-referrer');
    }
    frame.append(image);

    const fallback = document.createElement('span');
    fallback.className = 'tv-image-fallback';
    fallback.hidden = true;
    fallback.textContent = this.fallbackText;
    frame.append(fallback);
    return frame;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class HrWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const element = document.createElement('hr');
    element.className = 'tv-hr';
    return element;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

export class BulletWidget extends WidgetType {
  eq(): boolean {
    return true;
  }

  toDOM(): HTMLElement {
    const element = document.createElement('span');
    element.className = 'tv-list-bullet';
    element.textContent = '•';
    return element;
  }

  ignoreEvent(): boolean {
    return true;
  }
}
