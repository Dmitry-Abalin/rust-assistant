export interface PlatformBridge {
  platform: 'miniapp' | 'desktop';
  getInitData(): string | null;
  hapticFeedback(kind: 'light' | 'medium' | 'heavy'): void;
  openExternal(url: string): void;
}
