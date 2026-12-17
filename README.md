# WebAI Page & YouTube Chat

Автономное MV3-расширение для **десктопного Chrome** (боковая панель `Side Panel` + плавающая шторка) и **мобильного Titanium / Kiwi Browser** (плавающая шторка поверх страницы), работающее **без локального сервера, Python-скриптов и посредников**.

## Возможности

- **Транскрипт YouTube без ограничений (`src/extractors.js`)**:
  - Читает субтитры из `playerResponse.captionTracks` (`json3` / `xml`) с поддержкой таймкодов, а при необходимости автоматически раскрывает описание и нажимает «Показать расшифровку» (включая fallback для `m.youtube.com`).
- **Чтение всей страницы или выделения**:
  - Извлекает основной текст, заголовки, `Shadow DOM` и доступные `iframe` (исключая собственный UI расширения).
  - Поддерживает разбиение длинных видео/статей на части (`Чанки 1/N`), копирование и экспорт в Markdown (`Download/webai-chat/*.md`).
- **Переключатель ИИ-провайдеров (`src/providers.js` + `src/webai-driver.js`)**:
  - **DeepSeek Web** (`chat.deepseek.com`)
  - **Claude Web** (`claude.ai`)
  - **ChatGPT Web** (`chatgpt.com` / `chat.openai.com`)
  - **Qwen Web** (`chat.qwen.ai`)
  - **Gemini Web** (`gemini.google.com`)
  - **Grok Web** (`grok.com`)
  - **Другой веб-чат** (произвольный URL — Perplexity, Kimi, Mistral, AI Studio и др.)
  - **Прямой API** (опциональный OpenAI-совместимый SSE-клиент с Base URL и ключом)
- **Гибридный UI (`sidepanel/` + `src/overlay.js`)**:
  - На **десктопном Chrome** клик по иконке расширения открывает нативную **боковую панель (`chrome.sidePanel`)**, а кнопка `◱` позволяет вынести плавающую панель прямо поверх страницы.
  - На **мобильном Titanium / Kiwi**, где `chrome.sidePanel` недоступен, клик по иконке или кнопка `💬 ИИ` открывает **плавающую шторку в Shadow DOM** поверх текущей страницы.

## Установка

### Десктопный Google Chrome / Chromium
1. Откройте `chrome://extensions` и включите **Режим разработчика** (*Developer mode*).
2. Нажмите **Загрузить распакованное расширение** (*Load unpacked*) и выберите папку `webai-page-chat/`.
3. Заранее авторизуйтесь в нужных веб-чатах (`chat.deepseek.com`, `claude.ai`, `chatgpt.com`, `chat.qwen.ai`, `gemini.google.com`).

### Мобильный Titanium / Kiwi Browser (Android)
1. Откройте **Меню → Расширения** (`chrome://extensions`) и включите **Режим разработчика**.
2. Нажмите **«+ from .zip»** и выберите архив `webai-page-chat.zip` (либо распакованную папку `webai-page-chat/`).

## Проверка и тесты

```bash
node --test tests/run_tests.mjs
```

## Ограничения и честное поведение

- Для работы с веб-версиями ИИ требуется ваша активная сессия в браузере. Если на сайте ИИ появится экран входа или проверка Cloudflare/CAPTCHA, расширение честно сообщит об этом и предложит кнопку **«Открыть вкладку ИИ»** для ручного прохождения проверки.
