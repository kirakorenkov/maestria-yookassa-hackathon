import { Component, type ReactNode } from 'react';

/**
 * Тихая сеть под второстепенным куском экрана.
 *
 * Экранная граница ошибок (см. components/error-screen) заменяет собой ВЕСЬ
 * экран — это правильно для самого экрана, но не для довеска на нём. Если
 * падает плавающий виджет переписки, человек не должен терять из-за него
 * список заказов: заказы — то, зачем он пришёл, а виджет — удобство сбоку.
 *
 * Поэтому здесь падение гасится молча: кусок просто не показывается, а
 * ошибка уходит в консоль, где её видно нам и в отчёте о неполадке.
 * Оборачивать так можно только то, без чего экран остаётся собой.
 */
export class ErrorCatcher extends Component<
  { children: ReactNode; label: string },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    // Не молчим совсем: без строки в консоли сломанный виджет выглядит как
    // «его просто нет», и искать нечего
    console.error(`[${this.props.label}] не показан из-за ошибки:`, error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
