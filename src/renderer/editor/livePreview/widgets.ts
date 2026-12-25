import { WidgetType } from '@codemirror/view';
import type { ImageResolution } from '../../markdown/images';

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
