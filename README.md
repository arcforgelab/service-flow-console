# Service Flow Console

Локальная веб-консоль для параллельной работы с ProPresenter, когда основное приложение занято.

## Что умеет

- показывает текущий и следующий слайд
- показывает текущий playlist item, presentation, look, timers и layers
- позволяет переключать `next` и `previous`
- позволяет отправлять и очищать `stage message`
- позволяет очищать основные layer'ы
- позволяет запускать macros
- позволяет выбирать и применять looks
- показывает tree плейлистов и libraries
- открывает presentation lyrics через API
- позволяет редактировать локальные draft-версии текстов песен в браузере
- позволяет управлять таймерами через `start`, `stop`, `reset`
- показывает preview текущего live slide через thumbnail endpoint

## Запуск

### Production

```bash
npm run build
npm start
```

### Development

В одном окне:

```bash
npm run dev:server
```

Во втором окне:

```bash
npm run dev
```

Frontend будет доступен на `http://localhost:5173`, backend API на `http://localhost:4318`.

### PowerShell

После `npm run build` можно запускать и так:

```powershell
.\start-service-flow-console.ps1
```

## Настройка

Конфигурация хранится в [service-flow.config.json](/C:/Users/khris/Desktop/ProPresenter/service-flow.config.json).

- `baseUrl`: адрес ProPresenter API, обычно `http://127.0.0.1:1025`
- `accessToken`: bearer token, если вы настроили защиту перед API
- `refreshMs`: период автообновления

То же самое можно менять прямо в разделе `Подключение` внутри UI.

## Примечание

Приложение работает как локальная side-console и не вмешивается в интерфейс ProPresenter напрямую. Оно просто обращается к его HTTP API.

Важно: текущий ProPresenter API позволяет читать тексты песен через `GET /v1/presentation/{uuid}`, но не дает подтвержденного endpoint'а для записи lyrics обратно в presentation. Поэтому редактирование в этом инструменте сейчас работает как `local draft`, а не как write-back в ProPresenter.
