### Exception filter

Lapisan exception WebSockets bekerja seperti lapisan [exception filter](/exception-filters) HTTP, dengan satu perbedaan: alih-alih melempar `HttpException`, lemparlah `WsException`.

```typescript
throw new WsException('Invalid credentials.');
```

> info **Petunjuk** Class `WsException` diimpor dari package `@nestjs/websockets`.

Ketika sebuah handler melempar exception di atas, Nest menangkapnya dan memancarkan pesan `exception` ke client dengan struktur berikut:

```typescript
{
  status: 'error',
  message: 'Invalid credentials.',
  cause: {
    pattern: 'events', // pattern of the message that caused the exception
    data: { name: 'Nest' }, // payload of that message
  },
}
```

Property `cause` memungkinkan client mengaitkan error dengan pesan yang memicunya. Jika Anda meneruskan sebuah objek (bukan string) ke constructor `WsException`, Nest memancarkan objek tersebut apa adanya. Exception apa pun yang bukan `WsException` menghasilkan struktur yang sama, dengan `'Internal server error'` sebagai pesannya. Dengan adapter `ws`, yang tidak memiliki event bernama, client akan menerima string JSON dengan format `{{ '{' }} "event": "exception", "data": ... {{ '}' }}` sebagai gantinya.

#### Filter

Exception filter WebSocket berperilaku sama seperti exception filter HTTP. Contoh berikut menggunakan filter dengan cakupan method yang diinstansiasi secara manual. Seperti halnya aplikasi berbasis HTTP, Anda juga dapat menggunakan filter dengan cakupan gateway (yaitu, mendekorasi class gateway dengan `@UseFilters()`).

```typescript
@UseFilters(new WsExceptionFilter())
@SubscribeMessage('events')
onEvent(client, data: any): WsResponse<any> {
  const event = 'events';
  return { event, data };
}
```

> warning **Peringatan** Exception filter global (yang didaftarkan dengan `app.useGlobalFilters()` atau token `APP_FILTER`) tidak berlaku untuk gateway. Ikat exception filter WebSocket pada level gateway atau method dengan `@UseFilters()`.

#### Pewarisan

Biasanya, Anda akan membuat exception filter yang sepenuhnya dikustomisasi sesuai dengan kebutuhan aplikasi Anda. Namun, terkadang Anda mungkin ingin memperluas **core exception filter** dan meng-override perilakunya berdasarkan faktor tertentu.

Untuk mendelegasikan pemrosesan exception ke filter dasar, perluas `BaseWsExceptionFilter` dan panggil method `catch()` yang diwariskan.

```typescript
@@filename()
import { Catch, ArgumentsHost } from '@nestjs/common';
import { BaseWsExceptionFilter } from '@nestjs/websockets';

@Catch()
export class AllExceptionsFilter extends BaseWsExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    super.catch(exception, host);
  }
}
@@switch
import { Catch } from '@nestjs/common';
import { BaseWsExceptionFilter } from '@nestjs/websockets';

@Catch()
export class AllExceptionsFilter extends BaseWsExceptionFilter {
  catch(exception, host) {
    super.catch(exception, host);
  }
}
```

Implementasi di atas hanyalah kerangka yang mendemonstrasikan pendekatan tersebut. Exception filter yang diperluas secara nyata akan menambahkan **logika bisnis** Anda sendiri (misalnya, menangani berbagai kondisi).

Constructor `BaseWsExceptionFilter` menerima objek opsi. Atur `includeCause` ke `false` untuk menghilangkan property `cause` dari pesan error, atau teruskan fungsi `causeFactory(pattern, data)` untuk mengontrol bentuknya. `data` di dalam `cause` adalah objek pesan sebagaimana adanya ketika error ditangani, sehingga juga mencakup apa pun yang ditulis oleh guard, pipe, atau handler ke dalamnya. Mulai dari NestJS v12.7, ini dihilangkan untuk error dari `Observable` yang dikembalikan oleh sebuah handler.
