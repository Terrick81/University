const KEY = 'university.layout.v1';

export class LayoutStorage {
  constructor(cameras, notify, seating = null) {
    this.cameras = cameras;
    this.notify = notify;
    this.seating = seating;
    this.chairs = [];
    this.timer = null;
    this.dirty = false;
    this.suspended = false;
    this.errorReported = false;

    cameras.changed = () => this.schedule();
    if (seating) seating.changed = () => this.schedule();

    window.addEventListener('pagehide', () => this.flush());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.flush();
    });
  }

  snapshot() {
    return {
      format: 'university-layout',
      version: 1,
      savedAt: new Date().toISOString(),
      cameras: this.cameras.serialize(),
      chairs: this.seating ? this.seating.serialize() : this.chairs
    };
  }

  schedule() {
    if (this.suspended) return;
    this.dirty = true;
    if (this.timer === null) {
      this.timer = setTimeout(() => this.flush(), 800);
    }
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.dirty) return true;

    try {
      localStorage.setItem(KEY, JSON.stringify(this.snapshot()));
      this.dirty = false;
      this.errorReported = false;
      return true;
    } catch (error) {
      console.error('Ошибка сохранения расстановки:', error);
      if (!this.errorReported) {
        this.notify('Автосохранение недоступно. Используй экспорт JSON.');
      }
      this.errorReported = true;
      return false;
    }
  }

  apply(value) {
    if (
      value?.format !== 'university-layout' ||
      value.version !== 1 ||
      !Array.isArray(value.chairs) ||
      value.chairs.length > 10000
    ) {
      throw new Error('Неподдерживаемый формат расстановки.');
    }

    // Проверяем всё до изменения сцены.
    this.cameras.validate(value.cameras);
    const chairs = this.seating
      ? this.seating.validate(value.chairs)
      : JSON.parse(JSON.stringify(value.chairs));

    const previous = this.snapshot();
    this.suspended = true;

    try {
      this.cameras.restore(value.cameras);
      if (this.seating) this.seating.restore(chairs);
      this.chairs = chairs;
    } catch (error) {
      try {
        this.cameras.restore(previous.cameras);
        if (this.seating) this.seating.restore(previous.chairs);
        this.chairs = previous.chairs;
      } catch (rollbackError) {
        console.error('Ошибка восстановления прежней сцены:', rollbackError);
      }
      throw error;
    } finally {
      this.suspended = false;
    }
  }

  load() {
    try {
      const text = localStorage.getItem(KEY);
      if (!text) return false;
      this.apply(JSON.parse(text));
      this.notify('Камеры и рассадка восстановлены.');
      return true;
    } catch (error) {
      console.error('Ошибка загрузки расстановки:', error);
      this.notify(`Не удалось восстановить расстановку: ${error.message}`);
      return false;
    }
  }

  exportFile() {
    this.flush();
    const blob = new Blob(
      [JSON.stringify(this.snapshot(), null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download =
      `university-layout-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async importFile(file) {
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('Файл больше 5 МБ.');
    }

    const value = JSON.parse(await file.text());
    this.apply(value);
    this.schedule();

    if (this.flush()) {
      this.notify('Камеры и рассадка импортированы и сохранены.');
    } else {
      this.notify('Расстановка импортирована, но сохранить её в браузере не удалось.');
    }
  }
}