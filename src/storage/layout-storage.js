const KEY = 'university.layout.v1';

export class LayoutStorage {
  constructor(cameras, notify) {
    this.cameras = cameras;
    this.notify = notify;
    this.chairs = []; // Reserved for a future chair editor; round-trips unchanged.
    this.timer = null;
    this.dirty = false;
    this.suspended = false;
    this.errorReported = false;
    cameras.changed = () => this.schedule();
    window.addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.flush();
    });
  }
  snapshot() {
    return { format: 'university-layout', version: 1, savedAt: new Date().toISOString(),
      cameras: this.cameras.serialize(), chairs: this.chairs };
  }
  schedule() {
    if (this.suspended) return;
    this.dirty = true;
    // Throttle rather than debounce: long continuous movements are saved too.
    if (!this.timer) this.timer = setTimeout(() => this.flush(), 800);
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.snapshot()));
      this.dirty = false;
      this.errorReported = false;
    } catch {
      if (!this.errorReported) this.notify('Автосохранение недоступно. Используй экспорт JSON.');
      this.errorReported = true;
    }
  }
  apply(value) {
    if (value?.format !== 'university-layout' || value.version !== 1 ||
        !Array.isArray(value.chairs) || value.chairs.length > 10000) {
      throw new Error('Неподдерживаемый формат расстановки.');
    }
    this.cameras.validate(value.cameras);
    const chairs = JSON.parse(JSON.stringify(value.chairs));
    this.suspended = true;
    try {
      this.cameras.restore(value.cameras);
      this.chairs = chairs;
    } finally { this.suspended = false; }
  }
  load() {
    try {
      const text = localStorage.getItem(KEY);
      if (text) { this.apply(JSON.parse(text)); this.notify('Расстановка восстановлена.'); }
    } catch (error) { this.notify(`Не удалось восстановить расстановку: ${error.message}`); }
  }
  exportFile() {
    this.flush();
    const blob = new Blob([JSON.stringify(this.snapshot(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `university-layout-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  async importFile(file) {
    if (file.size > 5 * 1024 * 1024) throw new Error('Файл больше 5 МБ.');
    const value = JSON.parse(await file.text());
    this.apply(value);
    this.schedule();
    this.flush();
    this.notify('Расстановка импортирована.');
  }
}
